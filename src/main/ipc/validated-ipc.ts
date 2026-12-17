import type { IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { ValidationError } from '../services/errors'
import type { IpcHandleRegistrar } from './trusted-ipc'

/**
 * One entry per positional argument: schema-check it with its own failure
 * message, or hand it to a custom preprocess that validates and reshapes it
 * before the action runs. An `args` entry instead schema-checks the whole
 * argument array at once (no-argument and tuple channels).
 */
export type ValidatedIpcParam =
  | { readonly schema: z.ZodType<unknown>; readonly message: string }
  | { readonly args: z.ZodType<unknown>; readonly message: string }
  | { readonly preprocess: (input: unknown) => unknown }

type Parsed<Param> =
  Param extends { preprocess: (input: never) => infer R }
    ? R
    : Param extends { schema: z.ZodType<infer R> }
      ? R
      : Param extends { args: z.ZodType<infer R> }
        ? R
        : unknown

type ParsedArgs<Params extends readonly ValidatedIpcParam[]> = {
  [Index in keyof Params]: Parsed<Params[Index]>
}

/** Register one channel whose arguments are validated before the action runs. */
export function registerValidatedIpc<const Params extends readonly ValidatedIpcParam[]>(
  ipc: IpcHandleRegistrar,
  wrap: <T>(run: () => Promise<T>) => Promise<unknown>,
  channel: string,
  params: Params,
  action: (event: IpcMainInvokeEvent, ...parsed: ParsedArgs<Params>) => unknown
): void {
  ipc.handle(channel, (event, ...args: unknown[]) =>
    wrap(async () => action(event, ...parseValidatedParams(params, args)))
  )
}

function parseValidatedParams<Params extends readonly ValidatedIpcParam[]>(
  params: Params,
  args: unknown[]
): ParsedArgs<Params> {
  const parsed: unknown[] = []
  let position = 0
  for (const param of params) {
    if ('preprocess' in param) parsed.push(param.preprocess(args[position++]))
    else if ('args' in param) parsed.push(parseValidated(param.args, param.message, args))
    else parsed.push(parseValidated(param.schema, param.message, args[position++]))
  }
  return parsed as ParsedArgs<Params>
}

function parseValidated(
  schema: z.ZodType<unknown>,
  message: string,
  input: unknown
): unknown {
  const result = schema.safeParse(input)
  if (!result.success) throw new ValidationError(message)
  return result.data
}
