export default function afterPack(context: {
  electronPlatformName: string
  arch: number
  appOutDir: string
  packager: { projectDir: string; appInfo: { productFilename: string } }
}): Promise<void>
