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
   - `rename`: `{ "nome original": "nome no painel" }`;
   - `rooms`, `limits`, `allOffExclude`: usados pela versão B (veja abaixo).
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

## Versão B (`/b/`)

Uma segunda versão da página, em `http://IP-DO-DEBIAN:8090/b/`. A versão A continua em `/`.
Ela segue a análise FEW (decisão em primeiro lugar) e muda o seguinte:

- O cabeçalho é a **linha-resumo** ("Porta da Frente aberta · 3 ligados"). O horário só
  aparece quando os dados passam de 15 s sem atualização, com o aviso de que o estado
  pode estar errado. Não há botão "Atualizar".
- **Desligar tudo**: aparece só quando há algo ligado. O primeiro toque pede confirmação
  ("Toque de novo: desligar 3 itens"), que some sozinha em 4 s. Itens em
  `allOffExclude` (geladeira, roteador…) nunca são desligados por esse botão.
- **Cômodos**: com `rooms` no `config.json`, os botões ficam ordenados por cômodo e
  mostram o nome do cômodo no cartão. A ordem não muda ao tocar.
- **Sensores sem alerta** (porta fechada, temperatura normal) viram uma lista
  compacta no rodapé. Com `limits`, temperatura e umidade fora da faixa viram alerta.
- Ícones menores.

Para adicionar a versão B à Tela de Início, abra `/b/` no Safari antes de tocar em
"Adicionar à Tela de Início".

## Faixa de notícias

As duas versões mostram, no rodapé, uma manchete por vez, trocando a cada 12 s com
esmaecimento. O texto não corre pela tela: assim não compete com os alertas e não pesa
no iPad mini. O servidor no Debian lê os feeds RSS ou Atom a cada `refreshMinutes`
(o Safari do iOS 9 não consegue buscar sites de notícia direto). Mostra só manchetes
das últimas `maxAgeHours` horas, sem repetidas.

Configuração em `news` no `config.json`:
- `feeds`: lista de `{ "name", "url" }`. Qualquer RSS ou Atom em UTF-8 serve: jornal da
  cidade, previsão do tempo, ciência, esportes do time da casa…
- `blockWords`: pedaços de palavra que escondem a manchete (sem diferenciar maiúsculas).
  O exemplo já filtra crime e violência, para a tela da sala servir para a casa toda.
- Sem a chave `news`, a faixa não aparece.

### Charadas e piadas para crianças

Com `"jokes": { "enabled": true, "every": 3 }`, a faixa intercala uma charada a cada
3 manchetes. Sem `news`, mostra só charadas. A pergunta aparece primeiro e a resposta
vem 7 s depois, em verde, para dar tempo de pensar.

As charadas ficam em `data/piadas.json` (`{ "q": "pergunta", "a": "resposta" }`), escritas
à mão e revisadas para crianças. Dá para acrescentar as da família: o arquivo é relido
a cada atualização da faixa, sem reiniciar o serviço.

Se uma fonte falhar, as outras continuam; se todas falharem, ficam as últimas manchetes.
Erros de feed aparecem no log do serviço (`journalctl -u casa-painel`).

## Música: atalhos de playlist

Uma seção "Música" com um botão grande por playlist. O toque abre o **app Música** direto
na playlist; o play é dado lá, e o botão de início volta ao painel. Se houver uma caixa
AirPlay, o app Música manda o som para ela. No iOS 9, uma página web não consegue dar
play nem pausar o app Música, por isso o botão só abre a playlist.

Como pegar o link: no app Música (iPhone, Mac ou o próprio iPad), abra a playlist →
**Compartilhar → Copiar link**, e cole no `config.json`:

```json
"music": {
  "playlists": [
    { "name": "Música para Dormir", "url": "https://music.apple.com/br/playlist/..." }
  ]
}
```

- Links `music.apple.com` (formato de 2019 em diante) são convertidos para o formato
  antigo `itunes.apple.com/...?app=music`, que o iOS 9 reconhece. Para desligar a
  conversão: `"convertLinks": false`.
- Se algum link não abrir no app Música do iPad, dá para testar outro formato por
  playlist com `"openUrl": "..."`, que é usado do jeito que está.
- Também aparece um botão **App Música**, que só abre o app, para as playlists sem link
  (por exemplo, as montadas só com arquivos próprios). Para escondê-lo:
  `"showOpenApp": false`.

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
