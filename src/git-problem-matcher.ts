import * as core from '@actions/core'
import * as path from 'path'
import {fileURLToPath} from 'url'

const matcherPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'problem-matcher.json'
)

export function register(): void {
  core.info(`::add-matcher::${matcherPath}`)
}

export function unregister(): void {
  core.info('::remove-matcher owner=checkout-git::')
}
