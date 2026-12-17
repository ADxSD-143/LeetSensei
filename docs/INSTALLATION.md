# Install LeetSensei — beginner-friendly guide

**This guide is for the current Beta/source build.** LeetSensei is not yet available in the Chrome Web Store or Firefox Add-ons. You do not need Node.js or a terminal if you use the ready-made GitHub Actions build.

> **Before you start**
>
> - A GitHub account.
> - Chrome or Brave on desktop (recommended for this guide).
> - A LeetCode account that you can sign into in the same browser.
> - A GitHub repository where your solutions will be saved. Create an empty repository first, for example `leetcode-solutions`.
>
> The current public source build uses a fine-grained GitHub Personal Access Token (PAT). A build configured with the maintainer's OAuth client ID may show a GitHub device sign-in instead; follow the on-screen OAuth flow in that case.

## Part A — Download the ready-made extension

1. Open the [LeetSensei repository](https://github.com/ADxSD-143/LeetSensei).
2. Click the **Actions** tab.
3. Open the newest workflow run with a green check mark and **Success** status. Do not choose a red failed run or a run that is still in progress.
4. On the run summary, find the **Artifacts** section. It is near the bottom of the page.
5. Download **`leetsensei-chrome-1.0.0`** for Chrome or Brave. The Firefox artifact is only for Firefox.
6. Open your Downloads folder, right-click the downloaded ZIP, and choose **Extract All**.

[Open the Actions runs](https://github.com/ADxSD-143/LeetSensei/actions). GitHub Actions artifacts are temporary and are normally retained for 90 days. If the artifact is missing or expired, use the build-from-source instructions at the bottom of this page.

## Part B — Install in Chrome or Brave

1. Open a new browser tab.
2. For Chrome, enter `chrome://extensions`. For Brave, enter `brave://extensions`.
3. Turn **Developer mode** ON (usually a switch near the top-right).
4. Click **Load unpacked**.
5. In the extracted folder, select the **`chrome` folder** — select the folder that directly contains `manifest.json`. Do not select the ZIP file and do not select the outer Downloads folder.
6. When LeetSensei appears in the extensions list, click the puzzle-piece Extensions icon and pin LeetSensei to the toolbar.
7. Click the LeetSensei icon and open **Options** if the setup page does not open automatically.

**If Load unpacked says the manifest is missing:** you probably selected the wrong folder. Open the extracted folder and keep opening folders until you see `manifest.json`; select the folder containing that file.

## Part C — Create a GitHub token (current public source build)

LeetSensei needs permission to write accepted solutions into the repository you choose. Use a **fine-grained token**, not a classic token, and give it access to only that one repository.

1. First, create an empty destination repository on GitHub. It can be public or private. Remember its owner and repository name.
2. Open [GitHub fine-grained token creation](https://github.com/settings/personal-access-tokens/new).
3. Set **Token name** to `LeetSensei`.
4. Set **Resource owner** to the GitHub account that owns your destination repository.
5. Set an expiry date. A 90-day expiry is a reasonable starting point; you can renew the token later.
6. Under **Repository access**, choose **Only select repositories**.
7. Click **Select repositories** and select the exact repository you created in step 1. Check that the repository appears under the selected list.
8. Under **Permissions → Repository permissions**, add **Contents** and set it to **Read and write**.
9. Leave **Metadata** at **Read-only** (GitHub may add this automatically as a required permission).
10. Click **Generate token** and copy the token immediately. GitHub will not show the full token again.

**Important permission check:** the token details page should show the selected destination repository and **Read and write access to code** (Contents). If the repository list is empty, or Contents is Read-only, GitHub will reject sync with HTTP 403.

Never share your token in a screenshot, chat, issue, or commit. Anyone who has it may be able to write to the repository you selected. If it leaks, revoke it in GitHub settings immediately.

## Part D — Connect LeetSensei and choose your repository

1. Return to the LeetSensei setup page.
2. In the GitHub connection step, paste the fine-grained token into the token field and continue.
3. In **Destination repository**, load your repositories or enter the owner and repository name manually if the UI offers that option.
4. Select the destination repository you gave the token access to.
5. Load branches and select the branch you want to use (usually `main`).
6. Finish setup.

The setup should reach **Ready**. Before solving, use **Verify token** / **Verify again** if that control is visible. A successful setup should confirm that the repository is reachable, write access is available, and the selected branch exists.

**Setup screen reference:** this screenshot shows the three-step onboarding flow. Depending on how the build was configured, the GitHub step may show OAuth sign-in or a fine-grained token field.

![LeetSensei three-step onboarding screen](screenshots/store/01-connect.png)

**Options screen reference:** the full Options page shows the GitHub account, destination repository, synchronization and revision settings. Find the sections by their visible headings; the numbered steps above explain what to enter.

![LeetSensei Options page](screenshots/options.png)

## Part E — Make your first sync

1. Keep the same browser profile open and sign in to [LeetCode](https://leetcode.com/).
2. Open a problem and submit a solution.
3. Wait until LeetCode shows **Accepted**. Only Accepted submissions are eligible for sync.
4. Give LeetSensei a few seconds to process the submission.
5. Open your destination GitHub repository and check for the new topic/problem folder and solution file.
6. Open the LeetSensei dashboard to check your solve, XP, rank and revision information.

Use a problem you are happy to test with. Do not assume a successful setup screen proves the full sync: confirm that an actual commit and solution file appear in your GitHub repository.

## Common problems

### “GitHub responded with HTTP 403: Resource not accessible by personal access token”

The token is valid but does not have access/permission for the destination repository.

1. Open [Fine-grained tokens](https://github.com/settings/personal-access-tokens).
2. Open the LeetSensei token and edit its repository access.
3. Confirm **Only select repositories** includes the exact destination repository.
4. Confirm **Contents: Read and write** is enabled.
5. Save the changes.
6. Return to LeetSensei, click **Verify again**, then **Retry last sync**.

### “GitHub rejected the stored credentials” / HTTP 401

The token may have expired or been revoked. Create a replacement fine-grained token with the same repository selection and permissions, reconnect it in LeetSensei, then retry the last sync.

### Repository is reachable but sync still fails

- Confirm the selected owner/repository spelling and branch.
- Confirm the token's resource owner is the account that owns the destination repository.
- Confirm the selected branch exists.
- Open Options → **Diagnostics** and read the latest error. Do not post screenshots that expose a token.

### LeetSensei does not detect an Accepted submission

- Make sure you are on a LeetCode problem page in the same browser profile where the extension is installed.
- Confirm Accepted detection and automatic sync are enabled in Options.
- Refresh the LeetCode problem page and try one new Accepted submission.
- If it still fails, capture the diagnostic message and report it through the repository's issue tracker without including credentials.

## Security and privacy notes

- LeetSensei does not need your LeetCode password. Do not enter it into the extension.
- The GitHub token is stored in the browser extension's local storage and sent to GitHub's API. **It is not encrypted at rest**; someone with access to your browser profile files may be able to read it. Use a fine-grained token limited to one repository and set an expiry.
- Your solution source is sent to the GitHub repository you selected. Review the repository's visibility before using it.
- LeetSensei does not delete your repository files or force-push over branch history.
- Read [PRIVACY.md](../PRIVACY.md) and [SECURITY.md](SECURITY.md) for the full details.

## Licence — please read before using

LeetSensei is **proprietary, source-available software**, not an open-source project. The repository is public so people can inspect the code and install the permitted Beta copy.

Under the current [LICENSE](../LICENSE), an individual may install and use an unmodified copy for personal, non-commercial purposes. The current licence does **not** grant permission to modify, redistribute, resell, sublicense, or commercially exploit current proprietary material. Those uses require prior written permission.

**Historical MIT exception:** copies and versions distributed under MIT before 16 December 2026 remain governed by the MIT licence that applied to them. The project cannot retroactively withdraw permissions already granted for those copies. See [LICENSE-MIT-HISTORICAL.md](../LICENSE-MIT-HISTORICAL.md). Third-party dependencies and materials retain their own licences.

## Build from source (optional)

Only use this route if you are comfortable with a terminal and Node.js 20.11+.

```bash
git clone https://github.com/ADxSD-143/LeetSensei.git
cd LeetSensei
npm ci --include=dev
npm run build
```

Then load `dist/chrome` in Chrome/Brave using the steps in Part B. `npm run build` creates both `dist/chrome` and `dist/firefox`.

## Firefox (temporary installation)

1. Download and extract the `leetsensei-firefox-1.0.0` artifact.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…**.
4. Select `firefox/manifest.json` (the file, not its parent folder).

Firefox removes temporary add-ons when it restarts. A permanent install requires a signed Firefox Add-ons package; this Beta build is not published there.

## Updating or uninstalling

**Update:** download and extract the latest successful build, open `chrome://extensions` or `brave://extensions`, and click **Reload** on the LeetSensei card. If the extension package changed, use **Load unpacked** again and select the new extracted `chrome` folder. Keep using the same browser profile to retain local state.

**Uninstall:** remove LeetSensei from the browser's extensions page. This removes its local extension storage. Files already committed to your GitHub repository are not deleted. If you also want to remove those files, delete them manually from your repository.

---

Maintainer/developer release packaging is documented separately in [RELEASE.md](RELEASE.md).
