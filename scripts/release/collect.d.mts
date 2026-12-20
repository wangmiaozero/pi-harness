export function collect(
  input: string,
  output: string,
  version: string,
  revision: string,
  releaseNotes?: string
): Promise<Record<string, unknown>[]>
