import { previewHost } from '../browser/server'
import { underline } from 'ansicolor'
import fs from 'fs'
import { Renderer } from '../render/Renderer'
import { log } from './log'
import { RenderCliOptions } from './types'

const serverUrl = (port: number) => `http://${previewHost}:${port}`

export const render = async (
  resumeFile: string,
  { watch = false, headless = !watch, theme, outDir = '.', port = 8080 }: RenderCliOptions = {},
) => {
  const renderer = await Renderer.launch(
    resumeFile,
    { theme: theme!, outDir },
    {
      timeout: 0,
      defaultViewport: null,
      headless,
      pipe: true,
      args: ['--no-sandbox'],
    },
    { watch, headless },
  )

  if (watch && !headless) {
    try {
      port = await renderer.startFileServer(port)
    } catch (error) {
      await renderer.close()
      throw error
    }
  }

  await renderer
    .render()
    .then(() => renderer.addMenu(serverUrl(port)))
    .catch((err) => {
      log.error(err)
      if (!watch) {
        process.exit(1)
      }
    })

  if (watch) {
    log.dim(`\nWatching ${underline(resumeFile)} for changes...`)

    fs.watch(resumeFile, async (_event, filename) => {
      if (filename) {
        log.dim(`\n[${new Date().toISOString()}]`, underline(filename), 'changed', '\n')
        await renderer
          .render()
          .then(() => Promise.all([renderer.reloadPreview(), renderer.addMenu(serverUrl(port))]))
          .catch((err) => log.error(err))
      }
      return
    })
  }
}
