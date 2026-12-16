import express from 'express'
import { basename } from 'node:path'
import { log } from '../cli/log'

export const previewHost = '127.0.0.1'

export const startServer = (pdfPath: string, port: number) => {
  const app = express()

  // The output directory may also contain the source resume and unrelated files.
  app.get('/:file', (req, res) => {
    if (req.params.file !== basename(pdfPath)) {
      res.sendStatus(404)
      return
    }
    res.sendFile(pdfPath)
  })

  return app.listen(port, previewHost, () => log.dim(`Server listening on port: ${port}`))
}
