import * as github from '@actions/github'
import {fromPayload} from './ref-helper.js'
import {getServerApiUrl, getServerUrl} from './url-helper.js'

const PR_REF_PATTERN = /^refs\/pull\/[0-9]+\/(?:head|merge)$/

export interface IUnsafePrCheckoutInput {
  qualifiedRepository: string
  ref: string
  commit: string | undefined
  allowUnsafePrCheckout: boolean
  githubServerUrl?: string
  usesSsh?: boolean
}

export async function assertSafePrCheckout(
  input: IUnsafePrCheckoutInput,
  authToken: string
): Promise<void> {
  if (input.allowUnsafePrCheckout) {
    return
  }

  const eventName = github.context.eventName
  if (eventName !== 'pull_request_target' && eventName !== 'workflow_run') {
    return
  }

  const baseRepoId = fromPayload('repository.id')
  if (typeof baseRepoId !== 'number') {
    return
  }

  let prHeadRepoId: unknown
  let prHeadRepoFullName: unknown
  const prShas: string[] = []

  if (eventName === 'pull_request_target') {
    prHeadRepoId = fromPayload('pull_request.head.repo.id')
    prHeadRepoFullName = fromPayload('pull_request.head.repo.full_name')
    pushIfSha(prShas, fromPayload('pull_request.head.sha'))
    pushIfSha(prShas, fromPayload('pull_request.merge_commit_sha'))
  } else {
    const wrEvent = fromPayload('workflow_run.event')
    if (typeof wrEvent !== 'string' || !wrEvent.startsWith('pull_request')) {
      return
    }
    prHeadRepoId = fromPayload('workflow_run.head_repository.id')
    prHeadRepoFullName = fromPayload('workflow_run.head_repository.full_name')
    pushIfSha(prShas, fromPayload('workflow_run.head_commit.id'))
    // For `pull_request_target`-triggered workflow_run, `head_sha` is the base
    // default branch SHA (not the PR head)
    if (wrEvent !== 'pull_request_target') {
      pushIfSha(prShas, fromPayload('workflow_run.head_sha'))
    }
  }

  // (A) Fork PR?
  if (typeof prHeadRepoId !== 'number' || prHeadRepoId === baseRepoId) {
    return
  }

  // (B) We cannot check for all fork PR refs so check to see
  // if the resolved input points to the fork PR sha we have in the payload
  const repository = repositoryIdentity(input.qualifiedRepository)
  const repositoryMatchesPrHead =
    typeof prHeadRepoFullName === 'string' &&
    repository === prHeadRepoFullName.toLowerCase()
  const refMatchesPullPattern = PR_REF_PATTERN.test(input.ref)
  const commit = input.commit?.toLowerCase()
  const commitMatchesPrHeadSha = !!commit && prShas.includes(commit)

  if (
    !repositoryMatchesPrHead &&
    !refMatchesPullPattern &&
    !commitMatchesPrHeadSha
  ) {
    if (eventName === 'workflow_run' && !input.ref && commit) {
      const {owner, repo} = github.context.repo
      if (
        repository === `${owner}/${repo}`.toLowerCase() &&
        fetchesFromWorkflowServer(input) &&
        !(await commitIsInWorkflowHistory(authToken, owner, repo, commit))
      ) {
        throw new Error(
          'Refusing to check out the requested commit for this fork pull request. ' +
            'The commit is not verified to be in the workflow commit history. Use a trusted branch ref.'
        )
      }
    }
    return
  }

  throw new Error(
    `Refusing to check out fork pull request code from a '${eventName}' workflow. ` +
      `This workflow runs with the base repository's GITHUB_TOKEN, secrets, default-branch ` +
      `cache scope, and runner access. Fetching and executing a fork's code in that trusted ` +
      `context commonly leads to "pwn request" vulnerabilities. To opt in, review the risks ` +
      `at https://gh.io/securely-using-pull_request_target and set 'allow-unsafe-pr-checkout: true' ` +
      `on the actions/checkout step.`
  )
}

// Git transports resolve 'owner/repo.git' to 'owner/repo', so compare
// repositories without one terminal '.git' suffix.
function repositoryIdentity(qualifiedRepository: string): string {
  return qualifiedRepository.replace(/\.git$/, '').toLowerCase()
}

// SSH fetch URLs keep only the hostname, so the scheme and port cannot
// distinguish the checkout server from the workflow server.
function fetchesFromWorkflowServer(input: IUnsafePrCheckoutInput): boolean {
  const checkoutServer = getServerUrl(input.githubServerUrl)
  const workflowServer = getServerUrl()
  return input.usesSsh
    ? checkoutServer.hostname === workflowServer.hostname
    : checkoutServer.origin === workflowServer.origin
}

async function commitIsInWorkflowHistory(
  authToken: string,
  owner: string,
  repo: string,
  commit: string
): Promise<boolean> {
  const workflowSha = github.context.sha?.toLowerCase() || ''
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(workflowSha)) {
    throw new Error(
      'Unable to verify the requested commit: the workflow commit SHA is missing or invalid.'
    )
  }
  if (commit === workflowSha) {
    return true
  }

  try {
    // Compare immutable commits so the result does not depend on current PR metadata.
    const {data} = await github
      .getOctokit(authToken, {baseUrl: getServerApiUrl()})
      .rest.repos.compareCommitsWithBasehead({
        owner,
        repo,
        basehead: `${workflowSha}...${commit}`,
        per_page: 1
      })
    return (
      data?.base_commit?.sha === workflowSha &&
      data?.merge_base_commit?.sha === commit
    )
  } catch (error) {
    throw new Error(
      'Unable to verify the requested commit against the workflow commit history. ' +
        'Check that the checkout token has contents: read, or use a trusted branch ref.',
      {cause: error}
    )
  }
}

function pushIfSha(target: string[], value: unknown): void {
  if (typeof value === 'string' && value.length > 0) {
    target.push(value.toLowerCase())
  }
}
