# Configuration

**Settings** (`Ctrl + ,`) brings together server settings and browser preferences across eleven sections. The first eight sections read and write `config.json` on the Wish server; **Interface** and **Keyboard shortcuts** apply immediately in your browser; **Debug** runs read-only diagnostics.

For low-level fields not exposed in the UI, see the server's [Configuration Reference](https://github.com/WindustH/wish-core/blob/master/docs/user/configuration.md).

## How server edits save

Changes accumulate in a draft until you click **Save** (or leave a mobile settings screen). Existing secrets return masked as `<redacted>`; leaving them untouched preserves what is saved on disk. If another client modifies `config.json` while you're editing (`409`), Wish fetches the latest version, reapplies your changed fields, and saves cleanly.

Changes apply immediately to subsequent requests and commands without restarting Wish, except `listen`, `data_dir`, and `bearer_token_env` (which require editing `config.json` and restarting).

## Server sections

- **Sessions**: Sets defaults inherited by new sessions—default model and reasoning effort, initial working directory, fixed system instructions, and automatic compaction thresholds.
- **Accounts**: Centralizes shared API keys, `${ENV_NAME}` references, and interactive OAuth/device logins (**ChatGPT**, **Google Antigravity**, **GitHub Copilot**) so model, search, fetch, and image services can reuse one account cleanly. Deleting an account shows linked services and asks whether to remove them together.
- **Models**: Configures providers (`providers.*`), wire protocols, endpoints, proxy toggles, and per-model capabilities (context window, max output tokens, reasoning efforts, image support), plus a raw JSON view for custom headers.
- **Tools**: Configures which built-in tools (`shell`, `blob`, `history_search`, `ask_user`, `sessions`, `mcp`, `skills`) start enabled, parallel vs serial execution, `background_tools_on_input`, and the default host `shell` binary/arguments.
- **Extension tools**: Configures default delivery modes and ordered service lists for **Image generation**, **Web search**, and **Web fetch**, linking back to shared **Accounts**.
- **MCP**: Configures `stdio` and Streamable HTTP (`http`) MCP servers, per-session vs shared instance scope, idle timeouts, and live **Check** tool inspection.
- **Skills**: Adds extra `SKILL.md` directories, shows discovered skills across roots (including shadowed or invalid entries), and disables individual skills.
- **Network**: Sets the shared outbound proxy policy (`environment`, `manual`, or `direct`) and displays proxy environment variables visible to the Wish process.

Image services appear once in **Add service**. Choose among their bundled models inside the service editor, or enter a **Custom model ID**. Model selection updates the corresponding interface and available options while retaining the account and any custom base URL. Switching image protocols resets incompatible JSON parameters with a notification. Existing services remain unchanged until edited. Regional endpoints, subscription accounts, and API accounts remain separate choices.

Built-in video and audio generation and speech transcription are no longer configurable. Existing audio and video files can still be opened from the Library, including hidden artifacts. Older tool calls remain in session history as saved tool output.

### Custom model providers

For a compatible gateway or local model server, choose **Settings → Models → Add provider → Custom provider** (also available during first-run setup). For example, connect to a local OpenAI-compatible server with base URL `http://127.0.0.1:11434/v1`, protocol **OpenAI-compatible Chat**, and request path `/chat/completions`. `127.0.0.1` is relative to the machine running Wish Core. Choose **No authentication** for an endpoint that does not require a key, or **Bearer** and a shared account for one that does. If the service doesn't offer a model list, add its model ID by hand.

Old endpoint-only presets are no longer in the add picker. Existing entries are still editable, with their addresses, credentials, provider IDs, and session/default model selections unchanged. No need to re-add them.

## Browser-local sections

### Interface

Applies immediately to the current browser only:
- **Always use original images**: Loads full-resolution images instead of WebP thumbnails.
- **Theme**, **Text size** (saved per device), and **Language** (**Follow system**, **中文**, **English**).
- **Keep screen awake while running** and **Notify me when I'm needed** (both require HTTPS).
- **Web updates** (**Check for updates**) and **Install Wish**.
- **Clear local data**: Resets cached responses, drafts, theme/language/layout preferences, and sidebar widths while keeping your server sessions and remote sign-in connection intact.

### Keyboard shortcuts

Rebind application shortcuts, choose whether `Enter` sends or inserts a newline (**Send with Enter**), and control whether browser shortcuts (**Find**, **Caret browsing**, **Print**, **Save page**, **Developer tools**) pass through or stay suppressed inside the app.

### Debug

Runs **Connection diagnostics** (`/#/selftest?auto=1`) or previews the **First-run setup** wizard without modifying anything.

## Browser storage summary

| Store | What it holds | Cleared by **Clear local data** |
| --- | --- | --- |
| `localStorage` (`wish-webui.v1.*`) | Theme, language, UI toggles, text size, sidebar sizes, view state, shortcuts, and draft text | Yes |
| `localStorage` (`wish-webui.v1.connection*`) | Direct remote server URL and access token | No (**Sign out** clears it) |
| `localStorage` (`wish.modelColors`, `wish.providerGate.ready`) | Chart colors and cached onboarding status | No |
| IndexedDB (`wish-response-cache`) | Cached stats, charts, model catalogs, and provider labels | Yes |
| Service worker caches | App shell bundles and loaded font subsets | No |

## Shell environment variables

Under **Tools → Shell**, add preset variables as name/value rows. They apply from the next command, and existing processes retain their environment. Values are passed literally; saved values are masked and can be left untouched to preserve them. Session settings offer the same fields when using an independent Shell configuration.

When saving a new or changed manual network proxy, Wish asks whether Shell should use it too. **Use for both** enables **Follow network proxy**, which sets `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY` and their lowercase forms and follows future proxy changes. **Network only** saves without enabling it; **Cancel** keeps the draft unsaved. You can change this option later under Shell settings. Custom variables with the same names take priority. Network direct mode clears generated proxy variables; `NO_PROXY` stays inherited unless you provide a custom value.

## Terminal

**Settings → Terminal** lets you select the login shell, font size and terminal colors. The default Wish palette follows the app's appearance; individual text, background, cursor, selection and ANSI colors can be customized or reset in a compact color picker. **Import theme** accepts JSON (flat xterm colors, or a `colors`, `theme` or `terminal.colors` object) and iTerm2 `.itermcolors` files, up to 256 KiB. JSON colors use `#RGB` or `#RRGGBB`. Import replaces the custom palette; unspecified colors use Wish defaults. Preview first, then save to apply; invalid files leave your palette unchanged.

Persistence is off by default. Switching tabs, Wish sessions or pages keeps ordinary terminals running. Exiting or refreshing the Wish frontend closes them, including their jobs; use persistence for work that must survive this. Select tmux or zellij to attach to an existing session, optionally by name. Enable **Separate session for each Wish session** only when you want Wish to create isolated sessions automatically. Persistent sessions resume when you return; existing sessions keep their original shell.

The terminal connects automatically. Without persistence, Ctrl-D starts a new shell while the page remains open. Detaching from tmux/zellij stays disconnected until you reconnect. Its dedicated WebSocket carries input, output and resize messages, without a status/path bar taking space from the terminal.

Open **Keyboard shortcuts → Open keymap** to edit bindings, enable keyboard navigation or its focus indicator, and configure the exit sequence and timeout. On mobile the keymap opens as a secondary page.

### Terminal image previews and terminal type

Direct Yazi sessions prefer Kitty graphics. Applications such as img-tui can probe for Kitty and use direct transfers and regular image placements. Sixel and iTerm2 inline images are also supported. The pinned xterm.js beta does not implement Kitty Unicode placeholders. Inside a multiplexer, the application and multiplexer negotiate the image protocol.

Keep the `TERM` value supplied by the terminal. A login profile that unconditionally exports `TERM=xterm-kitty` can cause image placeholder glyphs and incorrect Neovim colors in Wish. Remove that override, or use `export TERM="${TERM:-xterm-256color}"` as a fallback. After changing the profile, start a new shell; an existing Wish shell can use `export TERM=xterm-256color` before restarting Yazi/Neovim. Genuine Kitty terminals retain their own `TERM` value.
