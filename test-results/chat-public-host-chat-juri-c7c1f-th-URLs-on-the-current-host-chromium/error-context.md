# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: chat-public-host.spec.ts >> chat.juristai.org serves login and keeps OAuth URLs on the current host
- Location: e2e\specs\nougat-public-host\chat-public-host.spec.ts:4:7

# Error details

```
Error: browserType.launch: Executable doesn't exist at C:\Users\aibns\AppData\Local\Packages\openai.codex_2p2nqsd0c76g0\AC\#!sandbox.{9cc8bbcc-046b-46c9-8e4b-4d6a22065a43}\ms-playwright\chromium_headless_shell-1234\chrome-headless-shell-win64\chrome-headless-shell.exe
╔════════════════════════════════════════════════════════════╗
║ Looks like Playwright was just installed or updated.       ║
║ Please run the following command to download new browsers: ║
║                                                            ║
║     npx playwright install                                 ║
║                                                            ║
║ <3 Playwright Team                                         ║
╚════════════════════════════════════════════════════════════╝
```