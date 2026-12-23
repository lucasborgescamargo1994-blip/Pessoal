/* ═══════════════════════════════════════════════════════════════════════════
   CONFIGURAÇÃO DA IA (MCP = Multi-Cloud Provider)

   Este é o arquivo que a Área Administrativa edita (aba "IA / MCP" → Salvar).
   Depois de salvar, é só subir este arquivo no GitHub: o sistema confere uma nova versão a cada
   2 horas (enquanto estiver aberto) e passa a usar a configuração atualizada sozinho.

   Se for editar à mão: mantenha o formato JSON válido (aspas duplas, sem vírgula sobrando no fim).
   As chaves ficam divididas em pedaços ("chave": [ ... ]) — o sistema junta os pedaços.
   Atenção: qualquer chave num sistema que roda no navegador pode ser vista por quem abrir o
   DevTools; use só chaves gratuitas/limitadas (ver README).
   ═══════════════════════════════════════════════════════════════════════════ */
window.BSOFT_MCP_CONFIG = {
  "versao": 28,
  "atualizadoEm": "2026-12-23T20:01:46.904Z",
  "atualizadoPor": "admin",
  "provedor": {
    "tipo": "openrouter",
    "baseUrl": "https://openrouter.ai/api/v1",
    "chave": [
      "sk-or-v1-95f8e",
      "a003f03bf5ef37",
      "8feedc0bf045e3",
      "a92bf15da62d33",
      "0821142c3bca4e",
      "f3a"
    ]
  },
  "cadeia": [
    {
      "modelo": "nvidia/nemotron-3.5-super-vl:free",
      "ativo": true
    },
    {
      "modelo": "nvidia/nemotron-3.5-lightning:free",
      "ativo": true
    },
    {
      "modelo": "nvidia/nemotron-3-ultra-550b-a55b:free",
      "ativo": true
    },
    {
      "modelo": "liquid/lfm-3-1.7b:free",
      "ativo": true
    }
  ],
  "rascunho": {
    "ativo": false,
    "modelo": "cohere/north-mini-code:free"
  },
  "prioritario": {
    "ativo": false,
    "tipo": "openrouter",
    "baseUrl": "",
    "chave": [],
    "modelo": ""
  },
  "visao": [
    "google:gemini-3.1-flash-lite",
    "google:gemini-flash-lite-latest",
    "google:gemini-3.5-flash-lite",
    "google:gemini-3-flash-preview",
    "google/gemma-4-31b-it:free",
    "google/gemma-4-26b-a4b-it:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "particle-ai/particle-1:free"
  ],
  "embeddings": {
    "modelo": "jina-embeddings-v3",
    "chave": [
      "jina_59e554b4ce3e4bfba5f7550ddb515ec7",
      "O3wfZe11iXINaz3azhRgd0-xpE5L"
    ]
  },
  "respostasRapidas": {
    "ativo": true,
    "limiarLexical": 0.8,
    "limiarSemantico": 0.92,
    "minTermos": 2,
    "usarNoContexto": true,
    "contextoMax": 3
  },
  "desambiguacao": {
    "ativo": false,
    "margem": 0.04,
    "certeza": 0.82,
    "minSimilaridade": 0.5,
    "maxOpcoes": 3,
    "maxTermos": 7
  },
  "esclarecimento": {
    "ativo": true,
    "maxRodadas": 2,
    "maxOpcoes": 5
  },
  "vozAoVivo": {
    "ativo": true,
    "chave": [
      "AIzaSyA3IOLjyy",
      "xIL3xlSDiEVvCu",
      "92JTgmD3vNQ"
    ],
    "voz": "Kore",
    "limiteMinutos": 5,
    "modelo": "",
    "funcaoToken": ""
  }
};
