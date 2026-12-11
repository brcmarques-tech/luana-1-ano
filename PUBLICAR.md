# Publicar hoje (contagem já visível, 2.0 escondido até 01/01/2027 00:00)

O que a Luana vê logo depois: **o site de sempre + o selo "faltam … pra nossa virada 🎆"**
(nas últimas 24 h vira tela inteira presa; às 23h do dia 31 o site vai para `/virada/`).
Nada do 2.0 aparece antes da virada: o site só destrava com a **hora do servidor** e a API
recusa a Luana (`403 {"erro":"ainda não"}`) até `2027-01-01T03:00:00Z`.

## Onde cada coisa roda (conferido em 11/12/2026)

| Parte | Onde | Publica a partir de |
|---|---|---|
| Site | **Render Static Site** `luana-1-ano` → https://luana-1-ano.onrender.com | branch `main` do GitLab (`bcm-tech/projetos-pessoais/luana-1-ano`) — o que está no ar hoje é o `91ef520` de `origin/main` (`/chat/` = página que volta para `/`) |
| API | **Render Web Service** `luana-api` → https://luana-api-88aw.onrender.com (hoje **"Failed service"**: não responde, deploy de 30/11 falhou por `DATABASE_URL` antigo) | branch `master` do GitLab (`bcm-tech/projetos-pessoais/luana-api`), auto-deploy |
| Banco | Neon (projeto `luana`) | — |

Não é Vercel: `luana-1-ano.vercel.app` dá `DEPLOYMENT_NOT_FOUND` e `luana.bcmtech.com.br` não
resolve (sem DNS). Não existe `vercel.json` nem `render.yaml`; o static do Render serve com
`Cache-Control: public, max-age=0, s-maxage=300` (a borda do Render/Cloudflare pode segurar até
5 min depois do deploy).

## Antes de começar

- Todo o trabalho dos agentes precisa estar **commitado** em `chat-wip` (site) e `chat-virada`
  (API). `git status` limpo nos dois (fora `.tmp-screens/`, `virada/maravilhas/` e as
  `virada/momentos/*.jpg` não rastreadas, que não vão).
- Git destes repos precisa de `-c safe.directory=*` (abaixo `G="git -c safe.directory=*"`).
- Precisa do Bruno: login no painel do Render (envs + acompanhar deploy) e chave SSH do GitLab
  para o push.

## 1) API primeiro (Render → `luana-api`)

### 1a. Envs no painel (Environment)

Só NOMES aqui; os valores estão no `env-prod.json` do scratchpad da sessão (nunca colar no chat).

Obrigatórias (todas estão no `env-prod.json`):
`DATABASE_URL` (Neon, o novo!) · `PUBLIC_API_URL` · `STORAGE_DRIVER` (=r2) · `R2_ACCOUNT_ID` ·
`R2_ACCESS_KEY_ID` · `R2_SECRET_ACCESS_KEY` · `R2_BUCKET` · `CHAT_STORAGE_CAP_GB` ·
`CHAT_TOKEN_BRUNO` · `CHAT_TOKEN_LUANA` · `CHAT_PIN_BRUNO` · `CHAT_PIN_LUANA` ·
`VAPID_PUBLIC_KEY` · `VAPID_PRIVATE_KEY` · `VAPID_SUBJECT` · `CF_TURN_KEY_ID` · `CF_TURN_API_TOKEN`

- `CHAT_PIN_*`: **mesmos códigos de dev** (`env-r2-dev.sh` / `env-prod.json` — conferido: são iguais).
- Conferir que já existe no serviço (é do site antigo, não está no `env-prod.json`): `ADMIN_SECRET`.
- Opcionais (têm padrão no código; só pôr se quiser mudar): `CHAT_UPLOAD_DAILY_GB` (3),
  `CALLS_TURN_CAP_HOURS` (300), `ACCESS_DAYS` (15), `GOOGLE_BOOKS_KEY`, `ADOIS_TEMPO_DESENHO_MS`,
  `CALL_GRACE_MS`, `CALL_RING_TIMEOUT_MS`.
- **NÃO pôr em produção** (só dev/teste): `LANCAMENTO_FORCAR`, `CARTAS_PUSH_DRY`,
  `LEMBRANCAS_PUSH_DRY`, `CARTAS_ABRE_MIN_S`, `R2_CLOCK_OFFSET_MS`, `CHAT_UPLOADS_DIR`.
  (`LANCAMENTO_FORCAR` é ignorada no Render de qualquer jeito: o código exige `RENDER` vazio.)
- `PORT` e `RENDER` o Render põe sozinho.

### 1b. Build/Start (Settings)

- Build Command: `yarn install --frozen-lockfile && yarn build`
  (o repo tem `yarn.lock` e **não** tem `package-lock.json`: `npm ci` falha. Testado limpo:
  `yarn install --frozen-lockfile` + `nest build` no merge.)
- Start Command: `node dist/main`
- Health Check Path: `/health`

### 1c. Merge e push (só com o OK do Bruno)

```bash
cd /d/linux/Documents/Luana/luana-api
G="git -c safe.directory=*"
$G fetch origin
$G checkout -B publicar-api origin/master
$G merge --no-ff chat-virada -m "2.0: chat, livros, chamadas, nós, virada (trancado até 01/01/2027 00:00)"
#   (dry-run de 11/12: merge limpo, sem conflito; resultado == chat-virada)
$G diff chat-virada --stat          # tem que sair vazio
$G push origin HEAD:master          # o Render faz o deploy sozinho
```

### 1d. Conferir a API (5–10 min; a 1ª chamada pode levar ~50 s acordando)

```bash
API=https://luana-api-88aw.onrender.com
curl -s $API/health                 # {"ok":true}
curl -s $API/hora                   # {"agora":<ms>}  (hora do servidor, sem login)
curl -s -w ' %{http_code}\n' $API/virada/carta   # {"erro":"ainda não","faltaMs":…} 403
# Luana bloqueada / Bruno liberado (códigos: os de dev; NÃO deixar o token no histórico):
TL=$(curl -s -X POST $API/chat/login -H 'content-type: application/json' -d '{"user":"luana","pin":"<código dela>"}' | node -pe "JSON.parse(require('fs').readFileSync(0)).token")
curl -s -w ' %{http_code}\n' -H "authorization: Bearer $TL" $API/chat/me   # {"erro":"ainda não"} 403
TB=$(curl -s -X POST $API/chat/login -H 'content-type: application/json' -d '{"user":"bruno","pin":"<código dele>"}' | node -pe "JSON.parse(require('fs').readFileSync(0)).token")
curl -s -o /dev/null -w '%{http_code}\n' -H "authorization: Bearer $TB" $API/chat/me   # 200
```
(O login da Luana cria um aparelho no banco; não dá para sair dele antes da virada — o logout
também é 403. Inofensivo; ou pule esse teste.)

Se o deploy falhar: ver Logs no Render (quase sempre env faltando ou `DATABASE_URL` errado).

## 2) Site (Render → `luana-1-ano`, Static Site)

### 2a. Merge e push

`origin/main` (91ef520) e `chat-wip` divergiram: o `main` remoto tem o chat antigo
adicionado/revertido. O dry-run de 11/12 deu **10 conflitos add/add, todos em `chat/`**
(`chat/index.html`, `chat/js/{api,app,config,map,media,push,util}.js`,
`chat/manifest.webmanifest`, `chat/sw.js`). Solução: ficar com o lado do `chat-wip` em tudo —
o resultado fica idêntico ao `chat-wip` (conferido: `git diff chat-wip` vazio).

```bash
cd /d/linux/Documents/Luana/luana-1-ano
G="git -c safe.directory=*"
$G fetch origin
$G checkout -B publicar origin/main
$G merge --no-ff chat-wip -m "Contagem da virada no site + 2.0 escondido até 01/01/2027 00:00"
$G checkout --theirs -- chat && $G add chat
$G diff --name-only --diff-filter=U  # tem que sair vazio
$G commit --no-edit
$G diff chat-wip --stat              # tem que sair vazio
$G push origin HEAD:main             # o Render publica o static sozinho
```

### 2b. Headers do static (Render → luana-1-ano → Redirects/Rewrites e Headers)

Recomendado (não obrigatório): para o celular pegar a versão nova na hora,
- `/sw.js` → `Cache-Control: no-cache`
- `/chat/sw.js` → `Cache-Control: no-cache`
- `/*.html` e `/` → `Cache-Control: no-cache`

Sem isso funciona igual: o HTML/JS já é rede-primeiro no service worker e o padrão do Render é
`max-age=0` (só a borda segura até 5 min).

### 2c. Conferir o site (depois do deploy "Live")

```bash
S=https://luana-1-ano.onrender.com
curl -s -o /dev/null -w '%{http_code}\n' $S/js/lancamento.js       # 200 (hoje é 404)
curl -s -o /dev/null -w '%{http_code}\n' $S/js/contagem-virada.js  # 200
curl -sI $S/ | grep -i '^date'                                      # tem Date (a trava usa)
curl -s $S/virada/js/dados.js | grep -c 'Feliz Ano Novo'            # 0 (carta não está no site)
```
No celular (aba anônima e depois no navegador normal):
1. `/` → "Você é a Luana?" + selo "faltam … pra nossa virada 🎆" no topo; nenhuma barra de abas.
2. `/chat/`, `/chat/videos/`, `/chat/mais/` → voltam para `/`.
3. `/virada/` → só o portão ("Nós 💛 a virada · entrar"); "entrar" leva à espera das 23h.
4. Adiantar o relógio do celular para 02/01/2027 e recarregar: continua tudo igual (o selo conta
   pela hora do servidor). Voltar o relógio ao automático depois.

O que foi simulado aqui (11/12, merge servido como `http://luana.test`, fora de localhost):
site antigo + selo, nenhum arquivo do 2.0 carregado (`app-tabs`, chat, sockets), `/chat/*`
voltando para `/`, `/virada/` no portão, e com o relógio do navegador em 02/01/2027 (com e sem
rede para a hora): nada abre, Vídeos voltam para `/`, botão da carta não aparece.

## 3) Manter a API acordada — cron-job.org (grátis)

O Render free dorme após 15 min sem uso e leva ~50 s para acordar (o app mostra
"acordando… 💛"). Criar em https://cron-job.org (conta do Bruno):

**Job 1 — "luana-api dia"**
- URL: `https://luana-api-88aw.onrender.com/health` · Método: `GET`
- Execution schedule → Custom: Minutes `0,5,10,15,20,25,30,35,40,45,50,55` ·
  Hours `0,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23` · Days of month: todos ·
  Months: todos · Days of week: todos
- Time zone: `America/Sao_Paulo`
- Request timeout: 30 s (máximo do plano) · Notificar em falha: opcional (e-mail do Bruno)
- Resultado: das 07:00 às 00:55 a cada 5 min; **sem ping da 01:00 às 06:55**.

**Job 2 — "luana-api virada" (só a noite de 31/12 → 01/01)**
- Mesma URL/método/fuso.
- Custom: Minutes os mesmos (`0,5,…,55`) · Hours `1,2,3,4,5,6` · Days of month `1` ·
  Months `January` · Days of week: todos.
- Junto com o Job 1, a noite da virada fica acordada a noite inteira.
- Depois de 01/01/2027: desativar o Job 2 (senão repete em 01/01/2028).

(750 h grátis/mês do Render: 18 h × 31 ≈ 560 h — sobra.)

## 4) Desfazer

- **Site**: Render → `luana-1-ano` → Events/Deploys → "Rollback" no deploy anterior (o do
  `91ef520`). Ou: `git revert -m 1 <hash do merge>` em `publicar` e `push origin HEAD:main`.
- **API**: Render → `luana-api` → Deploys → "Rollback". Ou `git revert -m 1 <hash>` e push em
  `master`. (O banco tem `synchronize: true`: colunas/tabelas novas ficam lá, sem estrago.)
- Desligar só a contagem, sem desfazer o resto: tirar a linha do `import('./contagem-virada.js…')`
  em `js/main.js` e publicar.

## Riscos conhecidos

- Tudo do 2.0 vai junto como arquivo estático (páginas `chat/*`, `virada/*`, o vídeo
  `virada/video/nossa-virada.mp4`, as ilustrações). O que trava é o JS (pela hora do servidor)
  e a API (403 para a Luana). Quem digitar a URL exata de um arquivo consegue baixar — só a
  carta saiu do site (agora vem de `GET /virada/carta`, que só responde depois da meia-noite).
- `/virada/` antes das 23h mostra o portão e a espera (contagem + playlist) — sem a história.
- Sem nenhuma hora do servidor (sem rede + nenhuma leitura nas últimas 6 h neste aparelho), a
  noite da virada não anda: fica no portão e tenta de novo a cada 15 s. Com rede, normal.
- A Luana logada no app antigo do dia 01/12: o banco é novo (Neon), então o token antigo não
  vale; depois da virada ela entra pelo "quem é você?" com o código dela.
