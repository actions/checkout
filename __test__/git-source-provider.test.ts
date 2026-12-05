import {expect, jest, test} from '@jest/globals'
import type {IGitSourceSettings} from '../src/git-source-settings.js'

const fetch = jest.fn()
jest.unstable_mockModule('../src/git-command-manager.js', () => ({
  createCommandManager: async () => ({
    fetch,
    tryDisableAutomaticGarbageCollection: async () => true,
    version: async () => ({checkMinimum: () => false}),
    sparseCheckout: async () => undefined,
    checkout: async () => undefined,
    log1: async () => ''
  }),
  MinimumGitSparseCheckoutVersion: '2.28'
}))
jest.unstable_mockModule('../src/fs-helper.js', () => ({
  fileExistsSync: () => false,
  directoryExistsSync: () => true
}))
jest.unstable_mockModule('../src/git-directory-helper.js', () => ({
  prepareExistingDirectory: async () => undefined
}))
jest.unstable_mockModule('../src/git-auth-helper.js', () => ({
  createAuthHelper: () => ({
    configureAuth: async () => undefined,
    removeAuth: async () => undefined,
    removeGlobalConfig: () => undefined
  })
}))

const {getSource} = await import('../src/git-source-provider.js')

test.each([
  {fetchDepth: 1, showProgress: true},
  {fetchDepth: 0, showProgress: false}
])(
  'forwards showProgress=$showProgress with fetchDepth=$fetchDepth',
  async input => {
    const settings: IGitSourceSettings = {
      repositoryPath: 'workspace',
      repositoryOwner: 'example',
      repositoryName: 'repo',
      ref: 'refs/heads/main',
      commit: '',
      clean: true,
      filter: undefined,
      sparseCheckout: [],
      sparseCheckoutConeMode: true,
      fetchDepth: input.fetchDepth,
      fetchTags: false,
      showProgress: input.showProgress,
      lfs: false,
      submodules: false,
      nestedSubmodules: false,
      authToken: '',
      sshKey: '',
      sshKnownHosts: '',
      sshStrict: true,
      sshUser: 'git',
      persistCredentials: false,
      workflowOrganizationId: undefined,
      setSafeDirectory: false,
      githubServerUrl: undefined,
      allowUnsafePrCheckout: false
    }

    await getSource(settings)

    expect(fetch).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({showProgress: input.showProgress})
    )
  }
)
