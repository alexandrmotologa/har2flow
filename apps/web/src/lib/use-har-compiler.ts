'use client';

import type { GraphOverrides } from '@har2flow/chain-solver';
import { compileHarProject, type CompiledHarProject } from '@har2flow/emitters';
import {
  parseClipboardCaptureToHar,
  type HarArchive,
  type HarFilterConfig,
} from '@har2flow/har-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompilerWorkerRequest, CompilerWorkerResponse } from '../workers/compiler.worker';

export interface CompilerState {
  compiled: CompiledHarProject | null;
  compileMs: number;
  isCompiling: boolean;
  error: string | null;
}

export function useHarCompiler(
  archive: HarArchive,
  config: HarFilterConfig,
  overrides: GraphOverrides,
): CompilerState & {
  parseAndCompileRawText: (rawText: string) => Promise<HarArchive>;
} {
  const [state, setState] = useState<CompilerState>(() => {
    try {
      const compiled = compileHarProject(archive, config, overrides);
      return { compiled, compileMs: 1, isCompiling: false, error: null };
    } catch (err) {
      return {
        compiled: null,
        compileMs: 0,
        isCompiling: false,
        error: err instanceof Error ? err.message : 'Compilation failed',
      };
    }
  });

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const pendingRawPromises = useRef(
    new Map<number, { resolve: (a: HarArchive) => void; reject: (e: Error) => void }>(),
  );

  useEffect(() => {
    if (typeof Worker === 'undefined') return;
    const worker = new Worker(new URL('../workers/compiler.worker.ts', import.meta.url));
    workerRef.current = worker;

    worker.addEventListener('message', (event: MessageEvent<CompilerWorkerResponse>) => {
      const msg = event.data;
      const pending = pendingRawPromises.current.get(msg.requestId);
      if (pending) {
        pendingRawPromises.current.delete(msg.requestId);
        if (msg.error || !msg.parsedArchive) {
          pending.reject(new Error(msg.error || 'Failed to parse capture'));
        } else {
          pending.resolve(msg.parsedArchive);
        }
      }

      if (msg.requestId === requestIdRef.current) {
        if (msg.error) {
          setState((prev) => ({
            ...prev,
            isCompiling: false,
            error: msg.error ?? 'Failed to parse capture',
          }));
        } else if (msg.compiled) {
          setState({
            compiled: msg.compiled,
            compileMs: msg.compileMs,
            isCompiling: false,
            error: null,
          });
        }
      }
    });

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const reqId = ++requestIdRef.current;
    const worker = workerRef.current;
    if (!worker) {
      const start = performance.now();
      try {
        const compiled = compileHarProject(archive, config, overrides);
        setState({
          compiled,
          compileMs: Math.max(1, Math.round(performance.now() - start)),
          isCompiling: false,
          error: null,
        });
      } catch (err) {
        setState({
          compiled: null,
          compileMs: 0,
          isCompiling: false,
          error: err instanceof Error ? err.message : 'Compilation failed',
        });
      }
      return;
    }

    setState((prev) => ({ ...prev, isCompiling: true, error: null }));
    const payload: CompilerWorkerRequest = {
      requestId: reqId,
      archive,
      config,
      overrides,
    };
    worker.postMessage(payload);
  }, [archive, config, overrides]);

  const parseAndCompileRawText = useCallback(
    (rawText: string): Promise<HarArchive> => {
      const worker = workerRef.current;
      if (!worker) {
        const parsed = parseClipboardCaptureToHar(rawText);
        compileHarProject(parsed, config, overrides);
        return Promise.resolve(parsed);
      }

      const reqId = ++requestIdRef.current;
      setState((prev) => ({ ...prev, isCompiling: true, error: null }));
      return new Promise<HarArchive>((resolve, reject) => {
        pendingRawPromises.current.set(reqId, { resolve, reject });
        const payload: CompilerWorkerRequest = {
          requestId: reqId,
          rawText,
          config,
          overrides,
        };
        worker.postMessage(payload);
      });
    },
    [config, overrides],
  );

  return { ...state, parseAndCompileRawText };
}
