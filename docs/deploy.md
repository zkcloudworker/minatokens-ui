# Deployment

A push to `devnet` deploys devnet.minatokens.com, and a push to `mainnet` deploys minatokens.com.

| | Devnet | Mainnet |
|---|---|---|
| Site | [devnet.minatokens.com](https://devnet.minatokens.com) | [minatokens.com](https://minatokens.com) |
| Branch | `devnet` | `mainnet` |
| GitHub environment | `devnet` | `production` |
| Vercel project | `minatokens-ui-devnet` | `minatokens-ui-mainnet` |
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

### 3. The Vercel projects
The projects `minatokens-ui-devnet` and `minatokens-ui-mainnet` are managed as code with Pulumi, outside of this repository. This covers their settings, domains and the rule that lets the workflows sign in. Don't change them by hand on Vercel: the next Pulumi run undoes it.

- **A new environment variable** must be added to the Pulumi configuration before the code that needs it is deployed. [.env.example](../.env.example) lists all of them.
- **A changed value** works only after a new deployment.
- **The sign-in rule** accepts only this repository, only the branch of the site, only the command `deploy`, and only the project of the site. So the workflows need no secrets and no variables on GitHub.

If you rename a project, change its name after `--project` in the workflow too.

### 4. Email and Slack
The site sends an email with a new API key, and one to each new subscriber of the news. Slack gets a message about both, also when an email could not be sent. The sending domain `mail.minatokens.com` at Mailgun, its DNS records and its key are part of the same Pulumi configuration. Both sites use them together.

- **To change an email,** edit [templates.ts](../src/lib/mail/templates.ts). `npm run mail:preview` writes all emails with sample data into a folder, as pages for the browser. It sends nothing.
- **The news** use at most half of the emails that Mailgun allows in a day, so that API keys still arrive.

### 5. Protect the branches
Open **Settings → Rules → Rulesets** and add a ruleset for `devnet` and `mainnet` with **Restrict deletions** and **Block force pushes**. Don't require a status check: GitHub would refuse the push of a merge commit, because it has no check yet. The deployment waits for the checks anyway.

## Problems

| Message | What to do |
|---|---|
| `Failed to exchange OIDC token for Vercel access token` | The sign-in rule in Vercel must fit the repository and the branch. Only one rule may fit. |
| `Command "vercel deploy" requires confirmation` | The project after `--project` does not exist, or the sign-in rule does not include it. |
| `Vercel couldn't match the commit author` | See step 2. |
| `These settings would be visible to everybody` | A setting with a secret has a name that starts with `NEXT_PUBLIC_`. Rename or delete it. |
| `The email with the key could not be sent, try again later` | Slack and the logs show the answer of Mailgun. After the problem is solved, the same request sends the key. |
| There are no logs in Better Stack | Both `LOGTAIL_SOURCE_TOKEN` and `LOGTAIL_URL` are needed. |
