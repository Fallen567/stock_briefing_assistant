# Install on a phone

Deploy the site first using [the hosting guide](../docs/hosting.md). Use HTTPS. From Settings open Install on this device and select Android or iPhone. Install before entering private holdings since a standalone browser can start with separate cookies. App shortcuts open Holdings and Market. The regular app icon opens About. Internet access is required for portfolio data.

## Android package after hosting

This is a Trusted Web Activity using the installed browser. It uses the same server and ongoing web updates. The repository contains a build helper. It does not include an APK, signing key, or public host.

1. Use Node 22 LTS and follow the [Chrome Bubblewrap quick start](https://developer.chrome.com/docs/android/trusted-web-activity/quick-start). Install the CLI with `npm install --global @bubblewrap/cli`. Follow its JDK and Android SDK setup prompts.
2. Run `node mobile/android.mjs check` to validate the local manifest. Then run `node mobile/android.mjs build https://your-domain` with your real HTTPS origin. It verifies the live manifest, icons, public portfolio setting and app shell before starting Bubblewrap.
3. Choose your stable Android package name and the /welcome start path. Keep the signing key outside the repository, back it up privately and reuse it for every release. Generated files stay in mobile/dist/android, which Git ignores.
4. Publish the Android project's assetlinks.json at /.well-known/assetlinks.json on your site, using your actual package name and the public SHA-256 certificate fingerprint. For Play distribution include the Play app signing fingerprint. Ensure the response is JSON over HTTPS without a redirect. Without verification Android can show a browser toolbar.
5. From mobile/dist/android use `bubblewrap install` on a connected test phone. Verify the launch screen, cookie retention after reopening, microphone and camera prompts, offline notice and permanent deletion. Keep signing keys and passwords out of chat and Git.
