import fs from 'node:fs';

export interface OperationDef {
  operationId: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  specPath: string;                 // "/1.0/tasks/{taskId}"
  routePath: string;                // "/api/1.0/tasks/:taskId"
  successStatus: number;
  op: any;                          // raw operation object
}

export interface LoadedSpec { spec: any; operations: OperationDef[]; }

let cache: { path: string; value: LoadedSpec } | null = null;

/** Loads rocketlane-openapi.json and derives the route table for all 79 operations. */
export function loadSpec(specPath: string): LoadedSpec {
  if (cache?.path === specPath) return cache.value;
  if (!fs.existsSync(specPath)) {
    throw new Error(`OpenAPI spec not found at ${specPath}. Put rocketlane-openapi.json in reference/ or set OPENAPI_PATH.`);
  }
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  const operations: OperationDef[] = [];
  for (const [p, item] of Object.entries<any>(spec.paths)) {
    for (const m of ['get', 'post', 'put', 'delete'] as const) {
      const op = item[m];
      if (!op) continue;
      const success = Object.keys(op.responses ?? {}).map(Number).filter((c) => c >= 200 && c < 300).sort()[0] ?? 200;
      operations.push({
        operationId: op.operationId,
        method: m.toUpperCase() as OperationDef['method'],
        specPath: p,
        routePath: '/api' + p.replace(/\{([^}]+)\}/g, ':$1'),
        successStatus: success,
        op,
      });
    }
  }
  const value = { spec, operations };
  cache = { path: specPath, value };
  return value;
}

/** Resolve a local $ref ("#/components/schemas/X") against the spec. */
export function deref(spec: any, node: any): any {
  if (node && typeof node === 'object' && typeof node.$ref === 'string') {
    const parts = node.$ref.replace(/^#\//, '').split('/');
    return deref(spec, parts.reduce((acc: any, k: string) => acc?.[k], spec));
  }
  return node;
}
