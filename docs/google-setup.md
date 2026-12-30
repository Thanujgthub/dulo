# Set up Google sign-in for Dulo releases

Do this once in the same Google Cloud project. If Dulo already has an external production project, use it and skip completed steps.

1. [New Project](https://console.cloud.google.com/projectcreate) → enter **Dulo** under **Project name** → **Create**. Select Dulo at the top.
2. [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) → **Enable**.
3. [Google Auth Platform](https://console.cloud.google.com/auth/overview) → **Get started** → set **App name** to **Dulo** and choose **User support email** → **Next** → **External** → **Next** → enter an address in **Contact Information** → **Next** → accept the **Google API Services User Data Policy** → **Continue** → **Create**. Use a monitored support account or a Google Group you manage for the public support address.
4. [Branding](https://console.cloud.google.com/auth/branding) → under **Authorized domains**, click **Add domain** and add the verified host of Dulo’s site → fill in the home page, privacy policy and terms links → **Save**. Verify ownership in [Search Console](https://search.google.com/search-console) if needed.
5. [Data Access](https://console.cloud.google.com/auth/scopes) → **Add or remove scopes** → select only `https://www.googleapis.com/auth/drive.file` → **Update** → **Save**.
6. [Audience](https://console.cloud.google.com/auth/audience) → **Publish app** → **Confirm** if asked → check **In production**.
7. [Clients](https://console.cloud.google.com/auth/clients) → **Create client** → **Application type** → **Desktop app** → name it **Dulo desktop** → **Create** → **Download JSON** before closing the dialog.
8. [GitHub Actions secrets](https://github.com/Thanujgthub/dulo/settings/secrets/actions) → **New repository secret** → name it `GOOGLE_JSON` → paste the contents of the downloaded JSON → **Add secret**. The release workflow includes it in the installers.

To show Dulo’s name and logo on Google’s screen, open [Branding](https://console.cloud.google.com/auth/branding) → **Verify Branding** → wait for **Ready to publish** → **Publish branding**. Google can grant `drive.file` before brand verification. First-time users still choose an account and allow Drive access. [Google’s consent setup](https://developers.google.com/workspace/guides/configure-oauth-consent), [Desktop setup](https://developers.google.com/identity/protocols/oauth2/native-app#create-authorization-credentials), [Branding](https://support.google.com/cloud/answer/15549049?hl=en).

## Optional website player

[Credentials](https://console.cloud.google.com/apis/credentials) → **Create credentials** → **API key** → open the key’s settings → under **Application restrictions**, choose **Websites** and add `https://thanujgthub.github.io/*` → under **API restrictions**, choose **Restrict key** and select only **Google Drive API** → **Save**. Put the key in the [GitHub Actions variable](https://github.com/Thanujgthub/dulo/settings/variables/actions) `GOOGLE_KEY`. In [Pages settings](https://github.com/Thanujgthub/dulo/settings/pages), set **Source** to **GitHub Actions**. Run the [Pages workflow](https://github.com/Thanujgthub/dulo/actions/workflows/pages.yml). If the site is unavailable, Dulo shares the Google Drive video page. [Google API key restrictions](https://docs.cloud.google.com/api-keys/docs/add-restrictions-api-keys).

## Building from source

For your own build, save your Desktop client JSON as `src/google.json` or put `google.json` in Dulo’s app data folder. A build with a bundled client uses it first when packaged. An unbundled local copy can still record and save videos. Use a [Personal project](https://console.cloud.google.com/auth/overview/personal?clientType=desktop) only for a private build whose Drive belongs to its creator.
