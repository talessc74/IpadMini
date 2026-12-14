# Painel da casa para iPad mini (iOS 9)

Página com botões grandes para ligar e desligar luzes, tomadas e interruptores e
ver sensores (portas, temperatura e outros). Conversa direto com o Homebridge pela
API do **homebridge-config-ui-x**, sem depender do app Casa nem do HomeKit.

```
iPad (Safari iOS 9) ──HTTP──▶ server.js no Debian :8090 ──▶ homebridge-config-ui-x :8581 ──▶ Homebridge
```

- `public/` — a página: HTML, CSS sem flexbox e **JavaScript ES5 puro** (XMLHttpRequest,
  sem fetch, sem arrow functions, sem let/const, sem módulos). Já vem com as meta tags
  para "Adicionar à Tela de Início" e com o ícone.
- `server.js` — servidor Node **sem dependências** (não precisa de `npm install`).
  Serve a página e repassa só duas operações para o Homebridge:
  `GET /api/state` (lista simplificada) e `POST /api/set` (liga/desliga).
  O usuário e a senha do Homebridge ficam só no Debian, nunca no iPad.
  Só aceita conexões de redes privadas (192.168.x, 10.x, 172.16–31.x, Tailscale 100.64/10).
- `deploy/casa-painel.service` — unidade systemd para subir junto com o Debian.
- `test/mock-homebridge.js` — Homebridge falso, para testar sem a casa.

## O que o Homebridge precisa

O config-ui-x só deixa ler e controlar acessórios pela API quando o Homebridge roda
em **modo inseguro** (`-I`, "Insecure Mode"). No hb-service isso fica nas
configurações de inicialização do Homebridge, na interface web do config-ui-x.
Depois de ligar, é preciso reiniciar o Homebridge. Para conferir: a aba
**Acessórios** da interface web passa a mostrar e controlar os acessórios.

Efeito colateral: com o modo inseguro, qualquer aparelho na rede local consegue ler
e controlar os acessórios do Homebridge sem pareamento HomeKit.

## Instalação no Debian (usuário `tales`)

1. Copiar a pasta para `/home/tales/casa-painel` (por `git clone` ou `scp`).
2. `cp config.example.json config.json` e editar:
   - `username` / `password`: um login do config-ui-x;
   - `homebridgeUrl`: normalmente `http://127.0.0.1:8581`;
   - `hide`: nomes (ou `uniqueId`) que não devem aparecer;
   - `rename`: `{ "nome original": "nome no painel" }`.
   - `chmod 600 config.json` (tem senha).
3. Testar: `node server.js` e abrir `http://IP-DO-DEBIAN:8090` num navegador.
4. Para iniciar sozinho:
   `sudo cp deploy/casa-painel.service /etc/systemd/system/` e
   `sudo systemctl enable --now casa-painel`.
5. Se houver firewall (ufw/nftables), liberar a porta 8090 para a rede de casa.

Precisa de Node no Debian; o que o Homebridge já usa serve (`node -v`).

## No iPad

O Tailscale não roda no iOS 9, então use o **IP da rede de casa** do Debian
(`ip -4 addr` no Debian, algo como `192.168.x.y`), não o `100.105.245.109`.

1. Safari → `http://192.168.x.y:8090`
2. Botão de compartilhar → **Adicionar à Tela de Início**.
3. Abrindo pelo ícone, a página fica em tela cheia, sem a barra do Safari.

O estado é atualizado a cada 4 segundos e quando o iPad volta do bloqueio.
Ao tocar num botão, ele muda na hora; se o comando falhar, volta ao estado anterior
e aparece uma faixa vermelha com o erro.

## Testar sem a casa

```
node test/mock-homebridge.js 18581 &
# config de teste: homebridgeUrl http://127.0.0.1:18581, usuário admin, senha "senha"
CASA_CONFIG=/caminho/config-teste.json node server.js
```

## Diagnóstico

- Com `"debug": true` no `config.json`, `GET /api/debug` mostra a resposta bruta do
  config-ui-x (útil para ver tipos de serviço que não aparecem no painel).
- Faixa vermelha "HTTP 400/500 em /api/accessories" quase sempre é o modo inseguro desligado.
- "login no Homebridge falhou": usuário/senha errados no `config.json`, ou o login
  usa código 2FA (não suportado; use um usuário sem 2FA).
