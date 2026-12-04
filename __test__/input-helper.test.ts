import * as core from '@actions/core'
import * as fsHelper from '../lib/fs-helper'
import * as github from '@actions/github'
import * as inputHelper from '../lib/input-helper'
import * as path from 'path'
import * as workflowContextHelper from '../lib/workflow-context-helper'
import {IGitSourceSettings} from '../lib/git-source-settings'

const originalGitHubWorkspace = process.env['GITHUB_WORKSPACE']
const gitHubWorkspace = path.resolve('/checkout-tests/workspace')

// Inputs for mock @actions/core
let inputs = {} as any

// Replicate @actions/core getInput behavior: it trims whitespace by default
// (String.prototype.trim(), which strips characters such as a leading U+FEFF BOM)
// unless trimWhitespace is explicitly set to false.
const getInputImpl = (name: string, options?: {trimWhitespace?: boolean}) => {
  const val = inputs[name] ?? ''
  if (options && options.trimWhitespace === false) {
    return val
  }
  return typeof val === 'string' ? val.trim() : val
}

// Shallow clone original @actions/github context
let originalContext = {...github.context}

describe('input-helper tests', () => {
  beforeAll(() => {
    // Mock getInput
    jest.spyOn(core, 'getInput').mockImplementation(getInputImpl as any)

    // Mock error/warning/info/debug
    jest.spyOn(core, 'error').mockImplementation(jest.fn())
    jest.spyOn(core, 'warning').mockImplementation(jest.fn())
    jest.spyOn(core, 'info').mockImplementation(jest.fn())
    jest.spyOn(core, 'debug').mockImplementation(jest.fn())

    // Mock github context
    jest.spyOn(github.context, 'repo', 'get').mockImplementation(() => {
      return {
        owner: 'some-owner',
        repo: 'some-repo'
      }
    })
    github.context.ref = 'refs/heads/some-ref'
    github.context.sha = '1234567890123456789012345678901234567890'

    // Mock ./fs-helper directoryExistsSync()
    jest
      .spyOn(fsHelper, 'directoryExistsSync')
      .mockImplementation((path: string) => path == gitHubWorkspace)

    // Mock ./workflowContextHelper getOrganizationId()
    jest
      .spyOn(workflowContextHelper, 'getOrganizationId')
      .mockImplementation(() => Promise.resolve(123456))

    // GitHub workspace
    process.env['GITHUB_WORKSPACE'] = gitHubWorkspace
  })

  beforeEach(() => {
    // Reset inputs
    inputs = {}
  })

  afterAll(() => {
    // Restore GitHub workspace
    delete process.env['GITHUB_WORKSPACE']
    if (originalGitHubWorkspace) {
      process.env['GITHUB_WORKSPACE'] = originalGitHubWorkspace
    }

    // Restore @actions/github context
    github.context.ref = originalContext.ref
    github.context.sha = originalContext.sha

    // Restore
    jest.restoreAllMocks()
  })

  it('sets defaults', async () => {
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings).toBeTruthy()
    expect(settings.authToken).toBeFalsy()
    expect(settings.clean).toBe(true)
    expect(settings.commit).toBeTruthy()
    expect(settings.commit).toBe('1234567890123456789012345678901234567890')
    expect(settings.filter).toBe(undefined)
    expect(settings.sparseCheckout).toBe(undefined)
    expect(settings.sparseCheckoutConeMode).toBe(true)
    expect(settings.fetchDepth).toBe(1)
    expect(settings.fetchTags).toBe(false)
    expect(settings.showProgress).toBe(true)
    expect(settings.lfs).toBe(false)
    expect(settings.ref).toBe('refs/heads/some-ref')
    expect(settings.repositoryName).toBe('some-repo')
    expect(settings.repositoryOwner).toBe('some-owner')
    expect(settings.repositoryPath).toBe(gitHubWorkspace)
    expect(settings.setSafeDirectory).toBe(true)
    expect(settings.allowUnsafePrCheckout).toBe(false)
  })

  it('qualifies ref', async () => {
    let originalRef = github.context.ref
    try {
      github.context.ref = 'some-unqualified-ref'
      const settings: IGitSourceSettings = await inputHelper.getInputs()
      expect(settings).toBeTruthy()
      expect(settings.commit).toBe('1234567890123456789012345678901234567890')
      expect(settings.ref).toBe('refs/heads/some-unqualified-ref')
    } finally {
      github.context.ref = originalRef
    }
  })

  it('requires qualified repo', async () => {
    inputs.repository = 'some-unqualified-repo'
    try {
      await inputHelper.getInputs()
      throw 'should not reach here'
    } catch (err) {
      expect(`(${(err as any).message}`).toMatch(
        "Invalid repository 'some-unqualified-repo'"
      )
    }
  })

  it('roots path', async () => {
    inputs.path = 'some-directory/some-subdirectory'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.repositoryPath).toBe(
      path.join(gitHubWorkspace, 'some-directory', 'some-subdirectory')
    )
  })

  it('sets ref to empty when explicit sha', async () => {
    inputs.ref = '1111111111222222222233333333334444444444'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.ref).toBeFalsy()
    expect(settings.commit).toBe('1111111111222222222233333333334444444444')
  })

  it('sets ref to empty when explicit sha-256', async () => {
    inputs.ref =
      '1111111111222222222233333333334444444444555555555566666666667777'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.ref).toBeFalsy()
    expect(settings.commit).toBe(
      '1111111111222222222233333333334444444444555555555566666666667777'
    )
  })

  it('sets sha to empty when explicit ref', async () => {
    inputs.ref = 'refs/heads/some-other-ref'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.ref).toBe('refs/heads/some-other-ref')
    expect(settings.commit).toBeFalsy()
  })

  it('does not reclassify a ref as sha when a BOM is prefixed', async () => {
    // A fork branch named "<U+FEFF>" + 40 hex chars. core.getInput trims the
    // BOM by default, which previously collapsed this into a bare SHA and
    // bypassed the unsafe fork PR checkout guard.
    inputs.ref = '\uFEFF522d932fae5296da51fdf431934425ecf891c6a2'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.commit).toBeFalsy()
    expect(settings.ref).toBe('522d932fae5296da51fdf431934425ecf891c6a2')
  })

  it('does not reclassify a sha-256 ref as sha when a BOM is prefixed', async () => {
    inputs.ref =
      '\uFEFF1111111111222222222233333333334444444444555555555566666666667777'
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.commit).toBeFalsy()
    expect(settings.ref).toBe(
      '1111111111222222222233333333334444444444555555555566666666667777'
    )
  })

  it('treats a sha surrounded by ascii whitespace as a commit', async () => {
    // ASCII whitespace can only come from the workflow author's YAML (git ref
    // names cannot contain it), so trimming it and treating the value as a
    // commit is safe.
    inputs.ref = '  1111111111222222222233333333334444444444  '
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.ref).toBeFalsy()
    expect(settings.commit).toBe('1111111111222222222233333333334444444444')
  })

  it('sets workflow organization ID', async () => {
    const settings: IGitSourceSettings = await inputHelper.getInputs()
    expect(settings.workflowOrganizationId).toBe(123456)
  })

  describe('workflow checkout server', () => {
    const originalServerUrl = process.env['GITHUB_SERVER_URL']
    const originalApiUrl = process.env['GITHUB_API_URL']
    const originalEventName = github.context.eventName
    const originalPayload = github.context.payload
    const workflowSha = '1234567890123456789012345678901234567890'
    const ancestorSha = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    const mockCompareCommits = jest.fn()

    beforeEach(() => {
      process.env['GITHUB_SERVER_URL'] = 'https://github.com'
      process.env['GITHUB_API_URL'] = 'https://api.github.com'
      github.context.eventName = 'workflow_run'
      github.context.payload = {
        repository: {id: 100, name: 'some-repo', owner: {login: 'some-owner'}},
        workflow_run: {
          event: 'pull_request',
          head_repository: {id: 200, full_name: 'fork-owner/some-repo'},
          head_sha: 'cccccccccccccccccccccccccccccccccccccccc'
        }
      }
      inputs.token = 'checkout-token'
      inputs.ref = ancestorSha
      mockCompareCommits.mockReset()
      mockCompareCommits.mockResolvedValue({
        data: {
          base_commit: {sha: workflowSha},
          merge_base_commit: {sha: ancestorSha}
        }
      })
      jest.spyOn(github, 'getOctokit').mockReturnValue({
        rest: {repos: {compareCommitsWithBasehead: mockCompareCommits}}
      } as any)
    })

    afterEach(() => {
      github.context.eventName = originalEventName
      github.context.payload = originalPayload
      jest.mocked(github.getOctokit).mockRestore()
      if (originalServerUrl === undefined) {
        delete process.env['GITHUB_SERVER_URL']
      } else {
        process.env['GITHUB_SERVER_URL'] = originalServerUrl
      }
      if (originalApiUrl === undefined) {
        delete process.env['GITHUB_API_URL']
      } else {
        process.env['GITHUB_API_URL'] = originalApiUrl
      }
    })

    it.each([
      'https://other.example.com',
      'http://github.com',
      'https://github.com:8443'
    ])(
      'skips workflow history on another server origin: %s',
      async serverUrl => {
        inputs['github-server-url'] = serverUrl

        await expect(inputHelper.getInputs()).resolves.toMatchObject({
          commit: ancestorSha
        })
        expect(github.getOctokit).not.toHaveBeenCalled()
        expect(mockCompareCommits).not.toHaveBeenCalled()
      }
    )

    it.each([
      [
        'https://github.example.com',
        'https://GITHUB.EXAMPLE.COM:443/',
        'https://github.example.com/api/v3'
      ],
      ['https://org.ghe.com', 'https://org.ghe.com/', 'https://api.org.ghe.com']
    ])(
      'uses the workflow API URL for workflow history on %s',
      async (workflowServer, checkoutServer, apiUrl) => {
        process.env['GITHUB_SERVER_URL'] = workflowServer
        process.env['GITHUB_API_URL'] = apiUrl
        inputs['github-server-url'] = checkoutServer

        await expect(inputHelper.getInputs()).resolves.toMatchObject({
          commit: ancestorSha
        })
        expect(github.getOctokit).toHaveBeenCalledWith('checkout-token', {
          baseUrl: apiUrl
        })
        expect(mockCompareCommits).toHaveBeenCalledTimes(1)
      }
    )

    it('verifies an SSH pin whose host matches the workflow server', async () => {
      inputs['ssh-key'] = 'some ssh private key'
      inputs['github-server-url'] = 'https://github.com:8443'
      mockCompareCommits.mockResolvedValue({
        data: {
          base_commit: {sha: workflowSha},
          merge_base_commit: {sha: workflowSha}
        }
      })

      await expect(inputHelper.getInputs()).rejects.toThrow(
        /Refusing to check out the requested commit/
      )
      expect(github.getOctokit).toHaveBeenCalledWith('checkout-token', {
        baseUrl: 'https://api.github.com'
      })
    })
  })

  describe('unsafe PR checkout guard', () => {
    const forkPayload = {
      repository: {id: 100},
      pull_request: {
        head: {
          sha: '1234567890123456789012345678901234567890',
          repo: {id: 200, full_name: 'attacker/fork'}
        },
        merge_commit_sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
      }
    }

    it('allows the default self-checkout on a fork pull_request_target', async () => {
      const originalEvent = github.context.eventName
      const originalPayload = github.context.payload
      const originalSha = github.context.sha
      try {
        github.context.eventName = 'pull_request_target'
        github.context.payload = forkPayload as any
        // Simulate a rebase/fast-forward merge where the base tip (event SHA)
        // equals the PR head SHA. The default self-checkout must still succeed.
        github.context.sha = '1234567890123456789012345678901234567890'
        const settings: IGitSourceSettings = await inputHelper.getInputs()
        expect(settings.commit).toBe('1234567890123456789012345678901234567890')
      } finally {
        github.context.eventName = originalEvent
        github.context.payload = originalPayload
        github.context.sha = originalSha
      }
    })

    it('refuses an explicit fork repository on pull_request_target', async () => {
      const originalEvent = github.context.eventName
      const originalPayload = github.context.payload
      try {
        github.context.eventName = 'pull_request_target'
        github.context.payload = forkPayload as any
        inputs.repository = 'attacker/fork'
        await expect(inputHelper.getInputs()).rejects.toThrow(
          /Refusing to check out fork pull request code/
        )
      } finally {
        github.context.eventName = originalEvent
        github.context.payload = originalPayload
      }
    })
  })
})
