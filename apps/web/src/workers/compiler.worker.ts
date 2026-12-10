import { compileHarProject, type CompiledHarProject } from '@har2flow/emitters';
import type { GraphOverrides } from '@har2flow/chain-solver';
import {
  parseClipboardCaptureToHar,
  type HarArchive,
  type HarFilterConfig,
} from '@har2flow/har-core';

export interface CompilerWorkerRequest {
  requestId: number;
  rawText?: string;
  archive?: HarArchive;
  config: HarFilterConfig;
  overrides: GraphOverrides;
}

export interface CompilerWorkerResponse {
  requestId: number;
  compiled?: CompiledHarProject;
  parsedArchive?: HarArchive;
  compileMs: number;
  error?: string;
}

self.addEventListener('message', (event: MessageEvent<CompilerWorkerRequest>) => {
  const { requestId, rawText, archive, config, overrides } = event.data;
  const start = performance.now();

  try {
    const resolvedArchive = rawText !== undefined ? parseClipboardCaptureToHar(rawText) : archive;
    if (!resolvedArchive) {
      throw new Error('No HAR archive or capture text provided.');
    }
    const compiled = compileHarProject(resolvedArchive, config, overrides);
    const compileMs = Math.max(1, Math.round(performance.now() - start));
    const response: CompilerWorkerResponse = {
      requestId,
      compiled,
      ...(rawText !== undefined ? { parsedArchive: resolvedArchive } : {}),
      compileMs,
    };
    self.postMessage(response);
  } catch (err) {
    const response: CompilerWorkerResponse = {
      requestId,
      compileMs: 0,
      error: err instanceof Error ? err.message : 'Failed to process capture',
    };
    self.postMessage(response);
  }
});
