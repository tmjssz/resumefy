import { createServer } from 'node:http'
import { expect, it } from 'vitest'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer } from './server'

it('serves only the selected PDF on loopback', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'resumefy-'))
  const pdf = join(dir, 'My #1.pdf')
  const { server } = await startServer(pdf, 0)
  try {
    const { address, port } = server.address() as AddressInfo
    expect(address).toBe('127.0.0.1')
    const url = `http://${address}:${port}`
    await writeFile(pdf, 'preview')
    await writeFile(join(dir, 'resume.json'), '{}')
    await writeFile(join(dir, 'other.pdf'), 'private')

    const response = await fetch(`${url}/My%20%231.pdf`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(await response.text()).toBe('preview')
    for (const file of ['resume.json', 'other.pdf']) {
      expect((await fetch(`${url}/${file}`)).status).toBe(404)
    }
  } finally {
    server.close()
    await rm(dir, { recursive: true, force: true })
  }
})

it('uses a free loopback port if another service owns the requested port', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'preview-'))
  const pdf = join(dir, 'sample.resume.pdf')
  const other = createServer((_, res) => res.end('other service')).listen(0, '127.0.0.1')
  try {
    await once(other, 'listening')
    const occupied = (other.address() as AddressInfo).port
    await writeFile(pdf, 'expected PDF')
    const { server, port } = await startServer(pdf, occupied)
    try {
      expect(port).not.toBe(occupied)
      const response = await fetch(`http://127.0.0.1:${port}/sample.resume.pdf`)
      expect(await response.text()).toBe('expected PDF')
    } finally {
      server.close()
    }
  } finally {
    other.close()
    await rm(dir, { recursive: true, force: true })
  }
})
