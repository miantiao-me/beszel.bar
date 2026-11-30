# Beszel

- Run `pnpm install`, `pnpm check`, `pnpm test`, and `pnpm build` here with the Node.js and pnpm versions declared by this project.
- Run the output in Metrix.Bar. Validate `dist/beszel.bar` with the host before publishing. Track the rebuilt `.bar` in this project's Git repository with its source.
- Use English for default documentation and UI text. Keep `README.zh-CN.md` and Simplified Chinese UI text current.
- For README preview screenshots in `docs/`, prioritize supported visible UI surfaces (panel, notch, large widget, and other visible UI such as `tray.content`), ordered by rendered area (`width × height`) descending. Render 2x lossless WebP images from isolated mock fixtures in both English and Simplified Chinese, using `<picture>` light/dark sources for theme-aware surfaces and a single dark image for `notch`.
- Keep the dashboard ID, settings keys, and stored data compatible with existing installs. See [DESIGN.md](DESIGN.md) for expected behavior.
- Keep development and runtime dependencies local to this project. Keep credentials and development output out of Git.
- License project code under Apache-2.0 and retain third-party notices.
