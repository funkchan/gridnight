import { retry } from './network.ts'
import { command, issues, omega, sonarHost } from './crew.ts'
import { pathToFileURL } from 'node:url'

export async function preflight(run = command, agent = omega, search = issues) {
  const failures: string[] = []
  for (const name of ['OPENAI_API_KEY', 'OMEGA_MODEL', 'SONAR_TOKEN'])
    if (!process.env[name]) failures.push('Missing ' + name)
  let host: string | undefined
  try { host = sonarHost() } catch (error) { failures.push((error as Error).message) }
  const checks = [
    ['git', 'rev-parse', 'HEAD'], ['gh', 'auth', 'status'], ['tirion', '--version'], ['sonar-scanner', '--version'],
    ['git', 'ls-remote', '--exit-code', 'origin', 'refs/heads/main']
  ]
  for (const [bin, ...args] of checks) {
    try { await retry(() => run(bin!, args)) } catch { failures.push([bin, ...args].join(' ') + ' unavailable') }
  }
  try {
    if (run('git', ['status', '--porcelain'])) failures.push('Commit work before starting live mode')
    if (!/^(git@github.com:|https:\/\/github.com\/)funkchan\/gridnight(\.git)?$/.test(run('git', ['remote', 'get-url', 'origin'])))
      failures.push('Check origin')
  } catch { failures.push('Git checkout unavailable') }
  if (host && process.env.SONAR_TOKEN) {
    try { await retry(search) } catch { failures.push('SonarCloud issue read failed') }
  }
  try { await retry(() => agent('Scout', 'Reply ready')) } catch { failures.push('Omega unavailable. Run npm run setup:omega and check provider credentials.') }
  if (failures.length) throw new Error(failures.join('\n'))
}

if (pathToFileURL(process.argv[1]!).href === import.meta.url) {
  preflight().then(() => console.log('Preflight passed')).catch((e: Error) => { console.error(e.message); process.exitCode = 1 })
}
