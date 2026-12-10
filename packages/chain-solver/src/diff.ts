import type { DependencyGraph, EndpointCluster } from './types.js';

export interface EndpointDiffItem {
  method: string;
  path: string;
  status: 'added' | 'removed' | 'changed' | 'unchanged';
  details: string[];
}

export interface HarDiffReport {
  oldEndpointCount: number;
  newEndpointCount: number;
  addedEndpoints: string[];
  removedEndpoints: string[];
  changedEndpoints: EndpointDiffItem[];
  oldEdgeCount: number;
  newEdgeCount: number;
  authChanged: boolean;
  breakingChangesCount: number;
}

function clusterSignature(c: EndpointCluster): string {
  return `${c.method} ${c.parameterizedPath}`;
}

function collectJsonKeys(obj: unknown, prefix = '$'): Set<string> {
  const keys = new Set<string>();
  if (!obj || typeof obj !== 'object') return keys;
  if (Array.isArray(obj)) {
    if (obj.length > 0) {
      for (const k of collectJsonKeys(obj[0], `${prefix}[]`)) keys.add(k);
    }
    return keys;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const full = `${prefix}.${k}`;
    keys.add(full);
    for (const child of collectJsonKeys(v, full)) keys.add(child);
  }
  return keys;
}

export function diffDependencyGraphs(
  oldGraph: DependencyGraph,
  newGraph: DependencyGraph,
): HarDiffReport {
  const oldMap = new Map(oldGraph.clusters.map((c) => [clusterSignature(c), c]));
  const newMap = new Map(newGraph.clusters.map((c) => [clusterSignature(c), c]));

  const addedEndpoints: string[] = [];
  const removedEndpoints: string[] = [];
  const changedEndpoints: EndpointDiffItem[] = [];
  let breakingChangesCount = 0;

  for (const [sig, oldCluster] of oldMap.entries()) {
    const newCluster = newMap.get(sig);
    if (!newCluster) {
      removedEndpoints.push(sig);
      breakingChangesCount += 1;
      continue;
    }

    const details: string[] = [];
    const oldReqKeys = collectJsonKeys(oldCluster.entries[0]?.requestBody, 'req');
    const newReqKeys = collectJsonKeys(newCluster.entries[0]?.requestBody, 'req');
    const oldResKeys = collectJsonKeys(oldCluster.entries[0]?.responseBody, 'res');
    const newResKeys = collectJsonKeys(newCluster.entries[0]?.responseBody, 'res');

    for (const k of newReqKeys) {
      if (!oldReqKeys.has(k)) {
        details.push(`+ request field ${k}`);
        breakingChangesCount += 1;
      }
    }
    for (const k of oldReqKeys) {
      if (!newReqKeys.has(k)) details.push(`- request field ${k}`);
    }
    for (const k of newResKeys) {
      if (!oldResKeys.has(k)) details.push(`+ response field ${k}`);
    }
    for (const k of oldResKeys) {
      if (!newResKeys.has(k)) {
        details.push(`- response field ${k}`);
        breakingChangesCount += 1;
      }
    }

    if (oldCluster.requestBodyEncoding !== newCluster.requestBodyEncoding) {
      details.push(
        `encoding changed: ${oldCluster.requestBodyEncoding} -> ${newCluster.requestBodyEncoding}`,
      );
      breakingChangesCount += 1;
    }

    if (details.length > 0) {
      changedEndpoints.push({
        method: newCluster.method,
        path: newCluster.parameterizedPath,
        status: 'changed',
        details,
      });
    }
  }

  for (const sig of newMap.keys()) {
    if (!oldMap.has(sig)) {
      addedEndpoints.push(sig);
    }
  }

  const oldAuthSigs = oldGraph.clusters
    .filter((c) => c.role === 'auth_root' || c.role === 'csrf_handshake')
    .map(clusterSignature)
    .sort()
    .join('|');
  const newAuthSigs = newGraph.clusters
    .filter((c) => c.role === 'auth_root' || c.role === 'csrf_handshake')
    .map(clusterSignature)
    .sort()
    .join('|');
  const authChanged = oldAuthSigs !== newAuthSigs;
  if (authChanged) breakingChangesCount += 1;

  return {
    oldEndpointCount: oldGraph.clusters.length,
    newEndpointCount: newGraph.clusters.length,
    addedEndpoints,
    removedEndpoints,
    changedEndpoints,
    oldEdgeCount: oldGraph.edges.length,
    newEdgeCount: newGraph.edges.length,
    authChanged,
    breakingChangesCount,
  };
}
