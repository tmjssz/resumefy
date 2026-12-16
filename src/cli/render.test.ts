import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Renderer } from '../render/Renderer'
import { log } from './log'
import { render } from './render'
import fs from 'fs'
import { ResumeBrowser } from '../browser'

vi.mock('ansicolor', () => ({
  underline: vi.fn((text) => text),
}))

vi.mock('./log', () => ({
  log: {
    error: vi.fn(),
    dim: vi.fn(),
  },
}))

vi.mock('fs', () => ({
  watch: vi.fn(),
  default: {
    watch: vi.fn(),
  },
}))

describe('render', () => {
  const resumeFile = 'test-resume.json'
  const options = {
    watch: false,
    headless: true,
    theme: 'jsonresume-theme-even',
    outDir: './output',
    port: 3333,
  }

  const puppeteerOptions = {
    timeout: 0,
    defaultViewport: null,
    headless: options.headless,
    pipe: true,
    args: ['--no-sandbox'],
  }

  const launchSpy = vi.spyOn(Renderer, 'launch')
  const renderSpy = vi.spyOn(Renderer.prototype, 'render')
  const addMenuSpy = vi.spyOn(Renderer.prototype, 'addMenu')
  const startFileServerSpy = vi.spyOn(Renderer.prototype, 'startFileServer')
  const reloadPreviewSpy = vi.spyOn(Renderer.prototype, 'reloadPreview')
  const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
    throw new Error('process.exit called')
  })

  let mockFileChange = async (_: string | null) => {}
  const fsWatchMock = (_: fs.PathLike, callback: fs.WatchListener<string> = () => {}) => {
    mockFileChange = async (file: string | null) => {
      await callback('change', file)
      // Wait for render to complete
      await new Promise(process.nextTick)
    }
    return {} as fs.FSWatcher
  }

  beforeEach(() => {
    vi.mocked(fs.watch).mockImplementation(fsWatchMock)
    launchSpy.mockImplementation(() => Promise.resolve(new Renderer(resumeFile, options, {} as ResumeBrowser)))
    renderSpy.mockImplementation(() => Promise.resolve())
    addMenuSpy.mockImplementation(() => Promise.resolve())
    startFileServerSpy.mockImplementation(async (port = 8080) => port)
    reloadPreviewSpy.mockImplementation(() => Promise.resolve())
    exitSpy.mockImplementation(() => {
      throw new Error('process.exit called')
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('should launch Renderer, call render and addMenu', async () => {
    await render(resumeFile, options)

    expect(Renderer.launch).toHaveBeenCalledWith(
      resumeFile,
      { theme: options.theme, outDir: options.outDir },
      puppeteerOptions,
      { watch: options.watch, headless: options.headless },
    )

    expect(Renderer.prototype.render).toHaveBeenCalledTimes(1)
    expect(Renderer.prototype.addMenu).toHaveBeenCalledTimes(1)
    expect(Renderer.prototype.addMenu).toHaveBeenCalledWith(`http://127.0.0.1:${options.port}`)
    expect(Renderer.prototype.startFileServer).not.toHaveBeenCalled()
  })

  it('should log error and exit process if render fails and not in watch mode', async () => {
    const error = new Error('Render error')
    renderSpy.mockRejectedValueOnce(error)

    await expect(() => render(resumeFile, options)).rejects.toThrow('process.exit called')

    expect(log.error).toHaveBeenCalledTimes(1)
    expect(log.error).toHaveBeenCalledWith(error)
    expect(exitSpy).toHaveBeenCalledTimes(1)
    expect(exitSpy).toHaveBeenCalledWith(1)

    expect(Renderer.prototype.render).toHaveBeenCalledTimes(1)
    expect(Renderer.prototype.addMenu).not.toHaveBeenCalled()
    expect(Renderer.prototype.startFileServer).not.toHaveBeenCalled()
  })

  describe('default options', () => {
    it('should use default outDir `.` if not passed', async () => {
      await render(resumeFile, { theme: options.theme })

      expect(Renderer.launch).toHaveBeenCalledWith(
        resumeFile,
        { theme: options.theme, outDir: '.' },
        puppeteerOptions,
        { watch: false, headless: true },
      )
    })

    it('should use default port 8080 if not passed', async () => {
      await render(resumeFile, { theme: options.theme })

      expect(addMenuSpy).toHaveBeenCalledWith('http://127.0.0.1:8080')
    })

    it('should use inverted watch flag for headless by default', async () => {
      await render(resumeFile, { theme: options.theme, watch: true })

      expect(Renderer.launch).toHaveBeenCalledWith(
        resumeFile,
        { theme: options.theme, outDir: '.' },
        { ...puppeteerOptions, headless: false },
        { watch: true, headless: false },
      )
    })
  })

  describe('watch mode', () => {
    const watchOptions = { ...options, watch: true, headless: false }

    it('closes the browser without adding a menu if server startup fails', async () => {
      const close = vi.spyOn(Renderer.prototype, 'close').mockResolvedValueOnce(undefined)
      const error = new Error('listen failed')
      startFileServerSpy.mockRejectedValueOnce(error)
      await expect(render(resumeFile, watchOptions)).rejects.toBe(error)
      expect(close).toHaveBeenCalledOnce()
      expect(addMenuSpy).not.toHaveBeenCalled()
      close.mockRestore()
    })

    it('uses the bound preview port for the first render and subsequent saves', async () => {
      startFileServerSpy.mockResolvedValueOnce(41234)
      await render(resumeFile, watchOptions)
      await mockFileChange(resumeFile)
      expect(addMenuSpy.mock.calls).toEqual([['http://127.0.0.1:41234'], ['http://127.0.0.1:41234']])
    })

    it('should start file server and watch for changes', async () => {
      await render(resumeFile, watchOptions)

      expect(log.dim).toHaveBeenCalledWith('\nWatching test-resume.json for changes...')
      expect(Renderer.prototype.startFileServer).toHaveBeenCalledTimes(1)
      expect(Renderer.prototype.startFileServer).toHaveBeenCalledWith(options.port)
      expect(fs.watch).toHaveBeenCalledWith(resumeFile, expect.any(Function))
    })

    it('should NOT start file server if is running in headless mode', async () => {
      await render(resumeFile, { ...watchOptions, headless: true })

      expect(log.dim).toHaveBeenCalledWith('\nWatching test-resume.json for changes...')
      expect(Renderer.prototype.startFileServer).not.toHaveBeenCalled()
      expect(fs.watch).toHaveBeenCalledWith(resumeFile, expect.any(Function))
    })

    it('should not exit process if render fails', async () => {
      const error = new Error('Render error')
      renderSpy.mockRejectedValueOnce(error)

      await render(resumeFile, watchOptions)

      expect(log.error).toHaveBeenCalledTimes(1)
      expect(log.error).toHaveBeenCalledWith(error)
      expect(exitSpy).not.toHaveBeenCalled()

      expect(Renderer.prototype.render).toHaveBeenCalledTimes(1)
      expect(Renderer.prototype.addMenu).not.toHaveBeenCalled()
      expect(Renderer.prototype.startFileServer).toHaveBeenCalledTimes(1)
      expect(Renderer.prototype.startFileServer).toHaveBeenCalledWith(options.port)
    })

    it('should reload preview and add menu if resume file changes', async () => {
      const date = new Date(2000, 1, 1, 13)
      vi.setSystemTime(date)

      await render(resumeFile, watchOptions)

      expect(Renderer.prototype.addMenu).toHaveBeenCalledTimes(1)
      expect(Renderer.prototype.reloadPreview).not.toHaveBeenCalled()
      expect(log.dim).toHaveBeenCalledTimes(1)

      await mockFileChange(resumeFile)

      expect(log.dim).toHaveBeenCalledTimes(2)
      expect(log.dim).toHaveBeenCalledWith(`\n[${date.toISOString()}]`, resumeFile, 'changed', '\n')
      expect(Renderer.prototype.reloadPreview).toHaveBeenCalledTimes(1)
      expect(Renderer.prototype.addMenu).toHaveBeenCalledTimes(2)
    })

    it('logs failed exports and keeps watching for the next save', async () => {
      await render(resumeFile, watchOptions)
      const error = new Error('PDF timeout')
      renderSpy.mockRejectedValueOnce(error)
      await mockFileChange(resumeFile)
      expect(log.error).toHaveBeenCalledWith(error)
      expect(reloadPreviewSpy).not.toHaveBeenCalled()
      await mockFileChange(resumeFile)
      expect(reloadPreviewSpy).toHaveBeenCalledTimes(1)
    })

    it('should do nothing if watch callback receives filename = null', async () => {
      await render(resumeFile, watchOptions)

      expect(Renderer.prototype.addMenu).toHaveBeenCalledTimes(1)
      expect(Renderer.prototype.reloadPreview).not.toHaveBeenCalled()

      await mockFileChange(null)

      expect(log.dim).toHaveBeenCalledTimes(1)
      expect(Renderer.prototype.addMenu).toHaveBeenCalledTimes(1)
      expect(Renderer.prototype.reloadPreview).not.toHaveBeenCalled()
    })

    it('should not throw if reloading the preview on file change fails', async () => {
      await render(resumeFile, watchOptions)

      expect(Renderer.prototype.addMenu).toHaveBeenCalledTimes(1)
      expect(Renderer.prototype.reloadPreview).not.toHaveBeenCalled()

      reloadPreviewSpy.mockRejectedValueOnce(new Error('Reload preview error'))

      await mockFileChange(resumeFile)

      expect(Renderer.prototype.reloadPreview).toHaveBeenCalledTimes(1)
      expect(Renderer.prototype.addMenu).toHaveBeenCalledTimes(2)
    })
  })
})
