export function verifyMacBundle(app: string, arch: string): Promise<{
  binaries: number
  signature: 'PASS'
  appleIdentity: 'NOT_VERIFIED'
  notarization: 'NOT_VERIFIED'
}>
export default function afterSign(context: unknown): Promise<void>
