# Wish Web tests

Keep tests, fixtures and test-only tooling here. Never import from `tests/` in
`src/`, `serve.ts` or the production Vite config. Test TypeScript uses its own
`tsconfig.json`; `register.mjs` resolves `@wish-web/` against the checkout and
reuses its installed dependencies. There is no separate test package to install.

## Web-only checks

Run from the Web root with Node 22.19+:

```sh
./pnpmw install --frozen-lockfile
./pnpmw test                                  # frontend/*.test.ts
./pnpmw test:types                            # includes test code
./pnpmw lint                                  # dependency boundaries and cycles
node tests/run.mjs unit attachment-mode.test.ts
CHROME=/usr/bin/google-chrome ./pnpmw test:browser ci
node tests/run.mjs browser source-preview-browser.mjs
```

`frontend/` contains the unit and browser fixtures. Browser checks use isolated
Chrome profiles, local fixtures and a shared Vite cache under `tests/.cache/`.
Use a short temporary path for Chrome sockets. Run one browser suite at a time.
Set `CHROME` to the installed executable. Some media and archive cases need
ffmpeg and 7-Zip. `browser-suites.json` must classify every browser scenario:
`ci` is the default; `extended` runs additional cases; `portable` runs both.
Failures write diagnostics under `tests/.artifacts/`. Set `ARTIFACTS_DIR` to
retain screenshots from successful runs too.

`hardware` is opt-in. Set `VIDEO_SAMPLE` for local media, `ANDROID_BASE_URL`
and `ANDROID_TAB_ID` for adb, and optionally `ANDROID_SERIAL`. The real PTY
case uses App's test server, Neovim and Yazi. Select one file at a time if only
some prerequisites are available.

## Integration with Wish App

`e2e/` holds Python integration tests and browser drivers. Use Python 3.11+,
Pillow, Chrome, ffmpeg, OpenSSH and stable Rust. Build Web as described in the
[developer guide](../docs/developer/README.md). The App checkout defaults to
`../wish-app`; set `WISH_APP_REPO` to use a different path.

```sh
export WISH_APP_REPO=/path/to/wish-app
python3 -B tests/run_e2e.py --list
(cd "$WISH_APP_REPO" && cargo build --locked)  # prime App's offline cache
./pnpmw build
python3 -B tests/run_e2e.py -k mentions
./pnpmw test:e2e
```

The runner loads `wish-app/tests/wish_test` only for integration. It starts
disposable local services with mock providers and exercises the built `dist/`
through the production proxy. No personal config or provider credentials are
required. Cases targeting special builds report skips without those inputs.
`fixtures/error_contract/v1.json` is a frozen copy of App's canonical samples:
the integration suite compares the two so Web units still run in a standalone clone.

For manual diagnostics, `./pnpmw selftest:api <url>` reads the specified proxy.
`BASELINE_REF=<commit> node tests/run.mjs benchmark` compares the Markdown
source map implementation with a local Git revision. `tests/tools/` contains
post-build font checks. Keep snapshots, caches and local secrets out of Git.
