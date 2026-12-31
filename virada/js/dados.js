// CONTEÚDO DA VIRADA 2026 → 2027 — edite aqui.
//
// Tudo que é texto/foto/música da experiência mora neste arquivo. O código
// nunca mostra capítulo sem texto: se `texto` estiver vazio, o capítulo some
// da história (é assim que os meses de jul–dez ficam escondidos até o Bruno
// escrever). Procure por "TODO Bruno" para ver o que falta.
//
// Fotos: caminhos relativos a /virada/. As de `fotos/` são cópias leves (webp)
// das fotos do site; pode trocar por qualquer outra (ex.: '../assets/img/balloons/balloon-30.jpg').
// O `-mini.webp` é a versão de 24 px que vira o fundo desfocado (barato no celular);
// se trocar a foto sem gerar mini, deixe `fundo` igual à foto (fica só sem o desfoque).

// ---- horários (Brasília, -03:00) -------------------------------------------
export const HORA_HISTORIA = new Date('2026-12-31T23:00:00-03:00').getTime();
export const HORA_VIRADA   = new Date('2027-01-01T00:00:00-03:00').getTime();
// a carta abre junto com a virada (sem selo até o fim do ano)
export const HORA_CARTA    = HORA_VIRADA;

// ---- músicas do casal ("era você" em 5 línguas) ----------------------------
export const MUSICAS = { // só uma (pedido do Bruno: a espera baixa ~20 MB, não 67)
  beijo:  { src: '../assets/audio/antes-do-primeiro-beijo.mp3', titulo: 'Antes do primeiro beijo' },
  // só nos fogos (Bruno, 30/12): 'Meia-Noite com Você', feita no Suno com a história dos dois; começa no refrão 'Feliz ano novo, meu amor' — inteira: os fogos levam o refrão e a história, e depois do vídeo ela segue com o refrão final no 'Feliz 2027'
  meianoite: { src: '../assets/audio/meia-noite-com-voce.mp3', titulo: 'Meia-Noite com Você' },
};
// ordem do player da espera
export const PLAYLIST_ESPERA = ['beijo'];
// a música que entra junto com os fogos (e `inicio` em segundos, se quiser cair no refrão)
export const MUSICA_VIRADA = { id: 'meianoite', inicio: 0 };

// ---- "Nossa história de 2026" (stories) -------------------------------------
// data:    o que aparece grande (Caveat)
// texto:   a frase. VAZIO = capítulo escondido.
// fotos:   1 ou 2 fotos (a 2ª entra no meio do capítulo, com corte suave);
//          3 ou mais = o capítulo passa por todas, ~3 s cada (Ken Burns em cada uma)
//          e a duração cresce sozinha para caber (ver SEG_POR_FOTO em historia.js)
// fundo:   versão mini (desfocada) para o fundo
// musica:  id de MUSICAS (troca com crossfade quando muda)
// segundos: duração do capítulo
export const CAPITULOS = [
  {
    data: 'DEZ 2025',
    texto: 'primeiro natal juntos, e agora noivos 💍🎄',
    fotos: ['fotos/dez25-natal.webp', 'fotos/dez25-anel.webp'],
    fundo: 'fotos/dez25-natal-mini.webp',
    musica: 'beijo',
    segundos: 8,
  },
  {
    data: 'JAN 2026',
    texto: 'o melhor início de ano de todos — porque foi com você 💛',
    fotos: ['fotos/jan26.webp'],
    fundo: 'fotos/jan26-mini.webp',
    musica: 'beijo',
    segundos: 8,
  },
  {
    data: 'FEV 2026',
    texto: 'primeiro carnaval juntos 🎉',
    fotos: ['fotos/fev26.webp', 'fotos/fev26-rua.webp', 'fotos/fev26-2.webp', 'fotos/fev26-3.webp'],
    fundo: 'fotos/fev26-mini.webp',
    musica: 'beijo',
    segundos: 8,
  },
  {
    data: 'MAR 2026',
    texto: 'é o nosso início né 💛',
    fotos: ['fotos/mar26.webp', 'fotos/mar26-2.webp', 'fotos/mar26-3.webp', 'fotos/mar26-4.webp'],
    fundo: 'fotos/mar26-mini.webp',
    musica: 'beijo',
    segundos: 7,
  },
  {
    data: 'ABR 2026',
    texto: 'te ensinei a andar a cavalo 🐴',
    fotos: ['fotos/abr26.webp', 'fotos/abr26-2.webp', 'fotos/abr26-3.webp', 'fotos/abr26-4.webp', 'fotos/abr26-5.webp'],
    fundo: 'fotos/abr26-mini.webp',
    musica: 'beijo',
    segundos: 7,
  },
  {
    data: 'MAI 2026',
    texto: 'obrigado por atravessar esse mês difícil comigo 💛',
    fotos: ['fotos/mai26.webp', 'fotos/mai26-2.webp', 'fotos/mai26-3.webp', 'fotos/mai26-4.webp'],
    fundo: 'fotos/mai26-mini.webp',
    musica: 'beijo',
    segundos: 8,
  },
  {
    data: '17/06/2026',
    texto: '1 ANO 💛 — e olha onde a gente chegou',
    fotos: ['fotos/jun26.webp', 'fotos/jun26-b.webp'],
    fundo: 'fotos/jun26-b-mini.webp',
    musica: 'beijo',
    segundos: 9,
    destaque: true,
  },
  {
    data: 'JUL 2026',
    texto: '', // TODO Bruno: julho 2026 — [escreva aqui]
    fotos: ['fotos/jul26.webp'], // TODO Bruno: foto de julho (esta é só sugestão)
    fundo: 'fotos/jul26-mini.webp',
    musica: 'beijo',
    segundos: 7,
  },
  {
    data: 'AGO 2026',
    texto: '', // TODO Bruno: agosto 2026 — [escreva aqui]
    fotos: ['fotos/ago26.webp'], // TODO Bruno: foto de agosto (sugestão)
    fundo: 'fotos/ago26-mini.webp',
    musica: 'beijo',
    segundos: 7,
  },
  {
    data: 'SET 2026',
    texto: '', // TODO Bruno: setembro 2026 — [escreva aqui]
    fotos: ['fotos/set26.webp'], // TODO Bruno: foto de setembro (sugestão)
    fundo: 'fotos/set26-mini.webp',
    musica: 'beijo',
    segundos: 7,
  },
  {
    data: 'OUT 2026',
    // fatos reais: as 5 músicas "era você" e o vídeo-surpresa de 31/10 às 23:59:59
    texto: 'a gente fez 5 músicas juntos — "era você" em 5 línguas 🎶 e no 31/10, às 23:59:59, o vídeo-surpresa',
    linhas: ['Antes do primeiro beijo', '君だった', 'C’était Toi', '너였어', 'Это ты'],
    fotos: ['fotos/out26.webp'], // TODO Bruno: trocar por uma foto de outubro, se tiver
    fundo: 'fotos/out26-mini.webp',
    musica: 'beijo',
    segundos: 10,
  },
  {
    data: 'NOV 2026',
    texto: '', // TODO Bruno: novembro 2026 — [escreva aqui]
    fotos: ['fotos/nov26.webp'], // TODO Bruno: foto de novembro (sugestão)
    fundo: 'fotos/nov26-mini.webp',
    musica: 'beijo',
    segundos: 7,
  },
  {
    data: 'DEZ 2026',
    texto: '', // TODO Bruno: dezembro 2026 — [escreva aqui]
    fotos: ['fotos/dez26.webp'], // TODO Bruno: foto de dezembro (sugestão)
    fundo: 'fotos/dez26-mini.webp',
    musica: 'beijo',
    segundos: 7,
  },
  {
    data: 'e agora…',
    texto: '2027 tá chegando. vem comigo ver os fogos? 🎆',
    fotos: ['fotos/e-agora.webp'],
    fundo: 'fotos/e-agora-mini.webp',
    musica: 'beijo',
    segundos: 9,
    final: true, // termina levando para a contagem final
  },
];

// ---- fotos que abrem nos fogos grandes (quadradas, leves) ------------------
export const FOTOS_FOGOS = [ // as 6 fotos de dez 2026 (Bruno, 30/12) — uma para cada explosão de foto do show, nenhuma repete, recorte quadrado; as de grupo vão inteiras com fundo desfocado
  'fotos/fogo27-1.webp', 'fotos/fogo27-2.webp', 'fotos/fogo27-3.webp', 'fotos/fogo27-4.webp', 'fotos/fogo27-5.webp', 'fotos/fogo27-6.webp',
];

// ---- vídeo da virada (o Bruno grava) ----------------------------------------
// Slot: virada/video/virada-2027.mp4. Vazio = a parte do vídeo não aparece (e nem
// pergunta pro servidor, pra não sujar o console com 404). Se o caminho estiver
// preenchido mas o arquivo não existir, também some sem erro.
// TODO Bruno: gravar, salvar em virada/video/virada-2027.mp4 e trocar '' por 'video/virada-2027.mp4'
export const VIDEO_VIRADA = '';

// ---- "Nossa virada" (vídeo animado do nosso 2026 → 2027) ------------------
// Cartão "🎬 Nossa virada" no "depois". Montado em virada/nossa-virada.html
// (cópia leve 720x1280). `video: ''` = o cartão não aparece.
export const NOSSA_VIRADA = { video: 'video/nossa-virada.mp4', capa: 'video/nossa-virada.webp' };

// ---- carta do Bruno, abre logo depois da virada ------------------------------
// O texto NÃO mora aqui (o código da página é público): vem da API,
// GET /virada/carta, que só responde depois de 01/01/2027 00:00 pela hora do
// servidor. O arquivo da carta fica em luana-api/src/virada/carta-2027.txt.
export const CARTA_2027 = { titulo: '', texto: '', assinatura: '' };
