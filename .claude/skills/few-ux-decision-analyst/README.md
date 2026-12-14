# Skill FEW — como instalar em cada ferramenta

A pasta segue o padrão aberto **Agent Skills** (`SKILL.md` com `name` e `description`).

| Ferramenta | Como usar |
|---|---|
| **Claude Code** | Copie a pasta para `~/.claude/skills/` (todos os projetos) ou `.claude/skills/` (um projeto). |
| **Claude.ai / app Claude** | Compacte a pasta em `.zip` e envie em *Configurações → Capabilities → Skills*. |
| **OpenAI Codex CLI** | Copie a pasta para `~/.codex/skills/` (ou `.agents/skills/` no projeto). |
| **Gemini CLI, Cursor, VS Code/Copilot e outros compatíveis** | Coloque em `.agents/skills/` ou na pasta de skills que a ferramenta indicar. |
| **ChatGPT (GPT personalizado), Gemini Gem, Copilot Studio etc.** | Cole o conteúdo do `SKILL.md`, sem o cabeçalho `---`, no campo de instruções. |
| **Via API / qualquer LLM** | Use o corpo do `SKILL.md` como *system prompt*. |

`references/seed-FEW.json` é a seed original, mantida para rastreabilidade; a skill não depende dela.
