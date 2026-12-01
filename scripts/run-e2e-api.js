import { createHash } from 'node:crypto'
import os from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'

const projectRoot = process.cwd()
const apiRoot = path.resolve(projectRoot, '../ScheduleSpark/ScheduleSpark.Api')
const projectFile = path.join(apiRoot, 'ScheduleSpark.Api.csproj')
const verificationId = createHash('sha256').update(apiRoot).digest('hex').slice(0, 12)
const outputDirectory = path.join(os.tmpdir(), 'schedulespark-e2e-verification', verificationId)
const outputPath = `${outputDirectory}${path.sep}`
const assemblyPath = path.join(outputDirectory, 'ScheduleSpark.Api.dll')

const build = spawnSync('dotnet', [
  'build',
  projectFile,
  '--no-restore',
  '--disable-build-servers',
  '-m:1',
  '-p:UseSharedCompilation=false',
  `-p:OutDir=${outputPath}`,
], { stdio: 'inherit', env: process.env })

if (build.error) throw build.error
if (build.status !== 0) process.exit(build.status ?? 1)

const server = spawn('dotnet', [
  assemblyPath,
  '--urls',
  'http://localhost:8081',
  '--contentRoot',
  apiRoot,
], { stdio: 'inherit', env: process.env })

server.on('error', (error) => {
  console.error('Could not start the E2E API server:', error)
  process.exitCode = 1
})
server.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  else process.exit(code ?? 1)
})
