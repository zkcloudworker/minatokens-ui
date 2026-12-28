# Deployment

A push to `devnet` deploys devnet.minatokens.com, and a push to `mainnet` deploys minatokens.com.

| | Devnet | Mainnet |
|---|---|---|
| Site | [devnet.minatokens.com](https://devnet.minatokens.com) | [minatokens.com](https://minatokens.com) |
| Branch | `devnet` | `mainnet` |
| GitHub environment | `devnet` | `production` |
| Variable with the Vercel project | `VERCEL_PROJECT_ID` | `VERCEL_PROJECT_ID_MAINNET` |
| Workflow | [deploy-devnet.yml](../.github/workflows/deploy-devnet.yml) | [deploy-mainnet.yml](../.github/workflows/deploy-mainnet.yml) |

Both workflows first run all checks in [ci.yml](../.github/workflows/ci.yml). Then they install the Vercel CLI in the version from [ci/vercel](../ci/vercel/package.json), sign in to Vercel with a short-lived identity token (OIDC), and upload the code. Vercel has no access to this repository, and GitHub stores no Vercel token.

## Release to mainnet

1. Test the change on devnet.minatokens.com with Auro: launch a token, mint, transfer, make an offer and buy it, make a bid and sell to it.
2. See what will be released:

   ```bash
   git fetch && git log --oneline origin/mainnet..origin/devnet
   ```

3. Merge and push:

   ```bash
   git checkout mainnet && git pull --ff-only &&
   git merge --no-edit devnet &&
   git push &&
   git checkout devnet
   ```

4. On GitHub, wait until **Deploy mainnet** is green. Then open minatokens.com.

**To undo a release,** open the project in Vercel and choose **Instant Rollback**. After that, new deployments don't go live until you promote one. Don't roll back the first release that was made with this workflow: the deployment before it has other settings. Fix the problem and push again.

**When the database changes,** run `npm run db:status` and `npm run db:deploy` before the push. Both sites use the same database.

## Set up once

You need admin rights for this repository and for the Vercel team.

### 1. Remove Vercel's GitHub app
On GitHub, open **Settings → Applications → Installed GitHub Apps**. If Vercel is listed, uninstall it. Sign in to Vercel by email or with a passkey, so that the app does not come back.

### 2. Check your commit address
Vercel deploys a commit only if its author is a member of the team. Compare `git log -1 --format=%ae` with **Account Settings → Emails** in Vercel.

### 3. Prepare both Vercel projects
In each project:
1. **Settings → Git:** disconnect the repository.
2. **Settings → Build and Deployment → Node.js Version:** `26.x`.
3. **Settings → Environment Variables:** add the settings from [.env.example](../.env.example), except `POSTGRES_URL_NON_POOLING`. Use separate values for the two sites where it is possible, for example for `MINATOKENS_API_KEY`.

### 4. Create the GitHub environments
Open **Settings → Environments** in this repository. First delete the environments that Vercel's app created, such as `Production`. GitHub does not distinguish upper and lower case in these names, so `production` would reuse the old one, and the claim `sub` below might not match. Then create:
- `devnet`, with `devnet` as the only allowed branch
- `production`, with `mainnet` as the only allowed branch

### 5. Allow the workflows in Vercel
In each project, open **Settings → Build and Deployment → OIDC Policies** and add a **Vercel CLI policy**. Choose **Custom provider**, not *GitHub Actions*, which asks for the GitHub app.

| Field | Devnet | Mainnet |
|---|---|---|
| Policy name | `deploy-devnet` | `deploy-mainnet` |
| Issuer URL | `https://token.actions.githubusercontent.com` | the same |
| Claim `aud` | `https://github.com/zkcloudworker` | the same |
| Claim `sub` | `repo:zkcloudworker/minatokens-ui:environment:devnet` | `repo:zkcloudworker/minatokens-ui:environment:production` |
| Claim `repository` | `zkcloudworker/minatokens-ui` | the same |
| Claim `ref` | `refs/heads/devnet` | `refs/heads/mainnet` |
| Commands | `deploy` | `deploy` |
| Token lifetime | 20 minutes, or the next longer option | the same |

### 6. Add the variables on GitHub
Open **Settings → Secrets and variables → Actions → Variables**. Add these as variables, not as secrets:

| Variable | Value |
|---|---|
| `VERCEL_ORG_ID` | `team_…`, from the settings of the team in Vercel |
| `VERCEL_PROJECT_ID` | `prj_…`, from the settings of the devnet project |
| `VERCEL_PROJECT_ID_MAINNET` | `prj_…`, from the settings of the mainnet project |

### 7. Protect the branches
Open **Settings → Rules → Rulesets** and add a ruleset for `devnet` and `mainnet` with **Restrict deletions** and **Block force pushes**. Don't require a status check: GitHub would refuse the push of a merge commit, because it has no check yet. The deployment waits for the checks anyway.

## Problems

| Message | What to do |
|---|---|
| `Failed to exchange OIDC token for Vercel access token` | Compare the policy with step 5, especially `sub`. Only one policy may match. |
| `The "team" input must be a canonical Vercel team ID` | `VERCEL_ORG_ID` is missing, is stored as a secret, or does not start with `team_`. |
| `Project not found` | Compare the two project variables with the projects in Vercel. |
| `Vercel couldn't match the commit author` | See step 2. |
| `These settings would be visible to everybody` | A setting with a secret has a name that starts with `NEXT_PUBLIC_`. Rename or delete it. |
| There are no logs in Better Stack | Both `LOGTAIL_SOURCE_TOKEN` and `LOGTAIL_URL` are needed. |
