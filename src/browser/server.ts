import express from 'express'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { basename } from 'node:path'
import { log } from '../cli/log'

export const previewHost = '127.0.0.1'

export const startServer = async (pdfPath: string, port: number) => {
  const app = express()

  // The output directory may also contain the source resume and unrelated files.
  app.get('/:file', (req, res) => {
    if (req.params.file !== basename(pdfPath)) {
      res.sendStatus(404)
      return
    }
    res.sendFile(pdfPath)
  })

  const server = app.listen(Number(port), previewHost)
  try {
    await once(server, 'listening')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
    log.warn(`Preview port ${port} is busy. Choosing an available port.`)
    server.listen(0, previewHost)
    await once(server, 'listening')
  }

  const address = server.address() as AddressInfo
  log.dim(`Preview server listening on http://${previewHost}:${address.port}`)
  return { server, port: address.port }
}
