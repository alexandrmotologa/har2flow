#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { diffDependencyGraphs } from '@har2flow/chain-solver';
import { compileHarProject } from '@har2flow/emitters';
import { DEFAULT_HAR_FILTER_CONFIG, type HarFilterConfig } from '@har2flow/har-core';

interface ParsedArgs {
  command: string;
  targetFile?: string;
  secondTargetFile?: string;
  outPath?: string;
  configPath?: string;
  name?: string;
  salt?: string;
  keepOptions?: boolean;
  excludeDomains: string[];
  includeDomains: string[];
  jsonMode: boolean;
  help: boolean;
  version: boolean;
}

const HELP_TEXT = `har2flow v0.1.0
Reverse-engineer browser .har captures into chained n8n workflows, OpenAPI 3.1 specs, Zod schemas, and MCP servers.

Usage:
  har2flow inspect <file.har> [options]
  har2flow compile <file.har> [--out <dir>] [options]
  har2flow diff <old.har> <new.har> [--json] [options]
  har2flow to-n8n <file.har> [-o workflow.n8n.json] [options]
  har2flow to-mcp <file.har> [-o ./mcp-server] [options]
  har2flow to-openapi <file.har> [-o openapi.yaml] [options]

Options:
  -o, --out <path>           Output file or directory (default: ./har2flow-out)
  -c, --config <path>        Load har2flow.config.json profile
  --name <string>            Custom workflow / MCP server name
  --salt <string>            Custom deterministic salt for secret fingerprinting
  --keep-options             Retain OPTIONS CORS preflight requests
  --exclude-domain <host>    Additional domain suffix to exclude (repeatable)
  --include-domain <host>    Restrict processing to specific domain suffix (repeatable)
  --json                     Print JSON output in inspect mode
  -h, --help                 Show this help
  -v, --version              Show version
`;

function parseCliArgs(argv: string[]): ParsedArgs {
  const result: ParsedArgs = {
    command: '',
    excludeDomains: [],
    includeDomains: [],
    jsonMode: false,
    help: false,
    version: false,
  };

  const positional: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '-h' || arg === '--help') {
      result.help = true;
    } else if (arg === '-v' || arg === '--version') {
      result.version = true;
    } else if (arg === '--json') {
      result.jsonMode = true;
    } else if (arg === '--keep-options') {
      result.keepOptions = true;
    } else if (arg === '-o' || arg === '--out') {
      result.outPath = argv[++i];
    } else if (arg === '-c' || arg === '--config') {
      result.configPath = argv[++i];
    } else if (arg === '--name') {
      result.name = argv[++i];
    } else if (arg === '--salt') {
      result.salt = argv[++i];
    } else if (arg === '--exclude-domain') {
      const val = argv[++i];
      if (val) result.excludeDomains.push(val);
    } else if (arg === '--include-domain') {
      const val = argv[++i];
      if (val) result.includeDomains.push(val);
    } else if (!arg.startsWith('-')) {
      positional.push(arg);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  result.command = positional[0] ?? '';
  result.targetFile = positional[1];
  result.secondTargetFile = positional[2];
  return result;
}

function loadConfig(args: ParsedArgs): Partial<HarFilterConfig> {
  let fileConfig: Partial<HarFilterConfig> = {};
  if (args.configPath) {
    const raw = fs.readFileSync(path.resolve(args.configPath), 'utf8');
    fileConfig = JSON.parse(raw) as Partial<HarFilterConfig>;
  }
  return {
    ...DEFAULT_HAR_FILTER_CONFIG,
    ...fileConfig,
    ...(args.name ? { name: args.name } : {}),
    ...(args.salt ? { salt: args.salt } : {}),
    ...(args.keepOptions !== undefined ? { keepOptions: args.keepOptions } : {}),
    includeDomains: [
      ...(fileConfig.includeDomains ?? []),
      ...args.includeDomains,
    ],
    excludeDomains: [
      ...(fileConfig.excludeDomains ?? []),
      ...args.excludeDomains,
    ],
  };
}

function writeMcpDir(targetDir: string, files: Record<string, string>): void {
  fs.mkdirSync(targetDir, { recursive: true });
  for (const [filename, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(targetDir, filename), content, 'utf8');
  }
}

export function runCli(argv: string[]): number {
  const args = parseCliArgs(argv);
  if (args.version) {
    process.stdout.write('0.1.0\n');
    return 0;
  }
  if (args.help || !args.command) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }

  const validCommands = new Set(['inspect', 'compile', 'diff', 'to-n8n', 'to-mcp', 'to-openapi']);
  if (!validCommands.has(args.command)) {
    process.stderr.write(`Unknown command "${args.command}". Run "har2flow --help".\n`);
    return 1;
  }
  if (!args.targetFile) {
    process.stderr.write(`Missing <file.har> argument for "${args.command}".\n`);
    return 1;
  }

  const absHarPath = path.resolve(args.targetFile);
  if (!fs.existsSync(absHarPath)) {
    process.stderr.write(`HAR file not found: ${absHarPath}\n`);
    return 1;
  }

  const rawHar = fs.readFileSync(absHarPath, 'utf8');
  const config = loadConfig(args);

  if (args.command === 'diff') {
    if (!args.secondTargetFile) {
      process.stderr.write('Missing <new.har> argument for "diff".\n');
      return 1;
    }
    const absNewPath = path.resolve(args.secondTargetFile);
    if (!fs.existsSync(absNewPath)) {
      process.stderr.write(`HAR file not found: ${absNewPath}\n`);
      return 1;
    }
    const oldCompiled = compileHarProject(rawHar, config);
    const newCompiled = compileHarProject(fs.readFileSync(absNewPath, 'utf8'), config);
    const report = diffDependencyGraphs(oldCompiled.graph, newCompiled.graph);

    if (args.jsonMode) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(
        [
          `har2flow diff: ${path.basename(absHarPath)} -> ${path.basename(absNewPath)}`,
          `Endpoints: ${report.oldEndpointCount} -> ${report.newEndpointCount}`,
          `Added (${report.addedEndpoints.length}): ${report.addedEndpoints.join(', ') || 'none'}`,
          `Removed (${report.removedEndpoints.length}): ${report.removedEndpoints.join(', ') || 'none'}`,
          `Changed (${report.changedEndpoints.length}): ${report.changedEndpoints.map((c) => `${c.method} ${c.path} (${c.details.join('; ')})`).join(' | ') || 'none'}`,
          `Auth chain changed: ${report.authChanged ? 'YES' : 'no'}`,
          `Breaking changes: ${report.breakingChangesCount}`,
        ].join('\n') + '\n',
      );
    }
    return 0;
  }

  const compiled = compileHarProject(rawHar, config);

  if (args.command === 'inspect') {
    if (args.jsonMode) {
      process.stdout.write(
        `${JSON.stringify(
          {
            primaryOrigin: compiled.pipeline.primaryOrigin,
            stats: compiled.pipeline.stats,
            clusters: compiled.graph.clusters.map((c) => ({
              id: c.id,
              stepName: c.stepName,
              role: c.role,
              method: c.method,
              path: c.parameterizedPath,
              hits: c.entries.length,
            })),
            edges: compiled.graph.edges,
            securityAudit: compiled.securityAudit,
          },
          null,
          2,
        )}\n`,
      );
      return compiled.securityAudit.passed ? 0 : 2;
    }

    const { stats } = compiled.pipeline;
    process.stdout.write(
      [
        `har2flow inspect: ${path.basename(absHarPath)}`,
        `Primary origin: ${compiled.pipeline.primaryOrigin || 'unknown'}`,
        `Compression: ${stats.rawCount} raw -> ${stats.retainedCount} retained API entries (${stats.compressionRatio}% stripped)`,
        `Secrets redacted: ${stats.secretsRedactedCount} occurrences (${stats.uniqueSecretsCount} unique fingerprints)`,
        `Clustered endpoints (${compiled.graph.clusters.length}):`,
        ...compiled.graph.clusters.map(
          (c) => `  - [${c.role}] ${c.method} ${c.parameterizedPath} (${c.entries.length} hits -> ${c.stepName})`,
        ),
        `Dependency edges (${compiled.graph.edges.length}):`,
        ...compiled.graph.edges.map(
          (e) =>
            `  - ${e.sourceStepName} (${e.sourcePath}) -> ${e.targetStepName} (${e.targetBindingLabel}) [${e.tokenKind}, conf=${e.confidence}]`,
        ),
        `Security & structure audit: ${compiled.securityAudit.passed ? 'PASSED' : 'FAILED'}`,
      ].join('\n') + '\n',
    );
    return compiled.securityAudit.passed ? 0 : 2;
  }

  if (args.command === 'to-n8n') {
    const outFile = path.resolve(args.outPath || 'workflow.n8n.json');
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, `${compiled.n8nJson}\n`, 'utf8');
    process.stdout.write(`Wrote n8n workflow -> ${outFile}\n`);
    return compiled.securityAudit.passed ? 0 : 2;
  }

  if (args.command === 'to-openapi') {
    const outFile = path.resolve(args.outPath || 'openapi.yaml');
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, compiled.spec.openApiYaml, 'utf8');
    process.stdout.write(`Wrote OpenAPI 3.1 spec -> ${outFile}\n`);
    return 0;
  }

  if (args.command === 'to-mcp') {
    const outDir = path.resolve(args.outPath || 'mcp-server');
    writeMcpDir(outDir, compiled.mcpBundle.files);
    process.stdout.write(`Wrote MCP server (${compiled.mcpBundle.toolNames.length} tools) -> ${outDir}\n`);
    return compiled.securityAudit.passed ? 0 : 2;
  }

  // compile
  const outDir = path.resolve(args.outPath || 'har2flow-out');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'workflow.n8n.json'), `${compiled.n8nJson}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'openapi.yaml'), compiled.spec.openApiYaml, 'utf8');
  fs.writeFileSync(path.join(outDir, 'schemas.zod.ts'), compiled.spec.zodFileContent, 'utf8');
  fs.writeFileSync(path.join(outDir, 'replay.sh'), compiled.curlReplayScript, 'utf8');
  fs.writeFileSync(
    path.join(outDir, 'claude_desktop_config.json'),
    `${compiled.mcpBundle.claudeMcpConfigJson}\n`,
    'utf8',
  );
  fs.writeFileSync(
    path.join(outDir, 'har2flow.config.json'),
    `${JSON.stringify(compiled.pipeline.config, null, 2)}\n`,
    'utf8',
  );
  fs.writeFileSync(
    path.join(outDir, 'har2flow.report.json'),
    `${JSON.stringify(
      {
        primaryOrigin: compiled.pipeline.primaryOrigin,
        stats: compiled.pipeline.stats,
        secrets: compiled.pipeline.secrets,
        edges: compiled.graph.edges,
        evaluations: compiled.graph.evaluations,
        securityAudit: compiled.securityAudit,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  writeMcpDir(path.join(outDir, 'mcp-server'), compiled.mcpBundle.files);

  process.stdout.write(
    `Compiled ${path.basename(absHarPath)} into ${outDir} (${compiled.graph.clusters.length} endpoints, ${compiled.graph.edges.length} edges, audit=${compiled.securityAudit.passed ? 'PASSED' : 'FAILED'})\n`,
  );
  return compiled.securityAudit.passed ? 0 : 2;
}

const isEntrypoint =
  process.argv[1] &&
  (process.argv[1].endsWith('index.js') || process.argv[1].endsWith('index.ts'));

if (isEntrypoint) {
  try {
    const code = runCli(process.argv.slice(2));
    process.exitCode = code;
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  }
}
