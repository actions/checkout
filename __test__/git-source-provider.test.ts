import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {expect, jest, test} from '@jest/globals'
import type {IGitSourceSettings} from '../src/git-source-settings.js'

jest.unstable_mockModule('../src/github-api-helper.js', () => ({
  tryGetRepositoryObjectFormat: async () => ({
    succeeded: true,
    format: 'sha1'
  })
}))

jest.unstable_mockModule('../src/git-auth-helper.js', () => ({
  createAuthHelper: () => ({
    configureAuth: async () => {},
    removeAuth: async () => {},
    removeGlobalConfig: () => {}
  })
}))

const {getSource} = await import('../src/git-source-provider.js')

test.each([
  [1, true],
  [1, false],
  [0, true],
  [0, false]
])(
  'passes git fetch progress for depth=%s and showProgress=%s',
  async (fetchDepth, showProgress) => {
    const directory = mkdtempSync(join(tmpdir(), 'checkout-progress-'))
    const fixture = join(directory, 'fixture')
    const trace = join(directory, 'git-trace')
    const savedEnv = process.env
    process.env = {
      ...process.env,
      RUNNER_TEMP: directory,
      GITHUB_WORKSPACE: directory,
      GIT_TRACE: trace,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: `url.${fixture}.insteadOf`,
      GIT_CONFIG_VALUE_0: 'https://checkout.example/demo/fixture',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: join(directory, 'unused-global-config')
    }
    try {
      execFileSync('git', ['init', '--quiet', '-b', 'main', fixture])
      execFileSync('git', [
        '-C',
        fixture,
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.test',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '--quiet',
        '--allow-empty',
        '-m',
        'fixture'
      ])

      const settings: IGitSourceSettings = {
        repositoryPath: join(directory, 'checkout'),
        repositoryOwner: 'demo',
        repositoryName: 'fixture',
        ref: 'refs/heads/main',
        commit: '',
        clean: false,
        filter: undefined,
        sparseCheckout: undefined as unknown as string[],
        sparseCheckoutConeMode: true,
        fetchDepth,
        fetchTags: false,
        showProgress,
        lfs: false,
        submodules: false,
        nestedSubmodules: false,
        authToken: 'unneeded-local-fixture-token',
        sshKey: '',
        sshKnownHosts: '',
        sshStrict: true,
        sshUser: '',
        persistCredentials: false,
        workflowOrganizationId: undefined,
        setSafeDirectory: false,
        githubServerUrl: 'https://checkout.example',
        allowUnsafePrCheckout: false
      }
      await getSource(settings)

      const fetch =
        readFileSync(trace, 'utf8')
          .split('\n')
          .find(
            line => line.includes('built-in: git ') && line.includes(' fetch ')
          ) ?? ''
      expect(fetch).toContain('fetch ')
      expect(fetch.includes('--progress')).toBe(showProgress)
    } finally {
      process.env = savedEnv
      rmSync(directory, {recursive: true, force: true})
    }
  },
  30000
)
