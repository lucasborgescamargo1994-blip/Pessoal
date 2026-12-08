// ═══════════════════════════════════════════════════════════════════════════
// Edge Function: status-sefaz
// ═══════════════════════════════════════════════════════════════════════════
// Apesar do nome (mantido pra não precisar recriar a função + o cron job já
// publicados), essa função atualiza os TRÊS serviços agora: SEFAZ, ANTT e
// Averbação. Lê cada fonte, grava um resumo (ok/alerta + detalhes) na tabela
// "StatusServicos" do Supabase (uma linha por serviço). O app
// (index.html do sistema) só lê essa tabela.
//
// 30/09/2026 -- SEFAZ: a 1ª versão lia direto
// https://www.nfe.fazenda.gov.br/portal/disponibilidade.aspx, mas o site do
// governo recusa conexão de IP de datacenter/nuvem (onde toda Edge Function
// roda) -- testei com cabeçalho de navegador simulado e nada mudou, é
// bloqueio de rede mesmo, não de User-Agent. Trocado pra ler o Monitor Sefaz
// da Webmania (monitorsefaz.webmaniabr.com), monitoramento de terceiros
// (não é a Receita Federal) que expõe um JSON público e limpo, sem esse
// bloqueio (testado ao vivo). Construído em cima do produto Instatus
// (instatus.com) -- ver a lista de status possíveis em
// https://instatus.com/help/api.
//
// 30/09/2026 -- ANTT: não existe painel oficial de disponibilidade em tempo
// real (nem da ANTT nem de terceiros conhecido) pra ler igual o SEFAZ. Em
// vez disso, lê o selo de status público do CIOT Online
// (ciotonline.com.br/status) -- uma emissora de CIOT credenciada pela ANTT
// que roda um health-check automático DIRETO contra a base da ANTT a cada
// hora e publica o resultado. Não é dado oficial da ANTT, é a melhor
// aproximação real disponível (o registro do CIOT depende da mesma base).
// Antes disso o ANTT era atualizado manualmente pelo admin -- trocado pra
// 100% automático a pedido (30/09/2026), então esse botão foi removido do
// app.
//
// 08/12/2026 -- AVERBAÇÃO: testa em paralelo os 5 portais de averbação
// integrados ao sistema (ATM, AverbePorto, Averbei, ELT SEG e Senig),
// conferindo se respondem HTTP 2xx dentro do tempo limite e sem página de
// erro/manutenção. Se algum falhar na 1ª tentativa, faz 1 nova tentativa
// rápida antes de marcar instabilidade, listando exatamente qual(is)
// portal(is) apresentou(aram) problema.
// Nota Senig: o servidor IIS 8.5 da Senig oferece apenas cifra TLS 1.2 CBC
// (TLS_ECDHE_RSA_WITH_AES_256_CBC_SHA384), que o motor TLS do Deno (rustls)
// recusa no handshake; o mesmo portal responde de forma idêntica na porta 80
// (HTTP), então a checagem usa urlCheck em HTTP com fallback para HTTPS caso
// a Senig atualize o TLS e desative HTTP no futuro.
//
// COMO PUBLICAR (painel do Supabase, não precisa de CLI):
//   1. Rode o arquivo sql/01_status_servicos.sql (SQL Editor) -- só precisa
//      1x, e só se a tabela/permissões ainda não existirem (a linha
//      "averbacao" é criada automaticamente pelo upsert na 1ª execução).
//   2. Edge Functions > abra "status-sefaz" > apague o conteúdo do editor >
//      cole este arquivo inteiro > Deploy function.
//   3. Teste manual: botão "Test"/"Invoke", método POST. Deve voltar
//      {"ok":true,"resultados":{"sefaz":{...},"antt":{...},"averbacao":{...}},"erros":[]}.
//   4. Cron job já configurado antes continua funcionando sem precisar
//      mexer em nada (mesma função, mesmo agendamento a cada 5 minutos).
//
// Nenhuma chave nova precisa ser configurada -- SUPABASE_URL e
// SUPABASE_SERVICE_ROLE_KEY já existem automaticamente em toda Edge Function.
// ═══════════════════════════════════════════════════════════════════════════

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const URL_MONITOR_SEFAZ = 'https://monitorsefaz.webmaniabr.com/components.json';
const URL_MONITOR_ANTT = 'https://ciotonline.com.br/status';

interface PortalAverbacao {
    nome: string;
    url: string;
    urlCheck?: string;
}

const PORTAIS_AVERBACAO: PortalAverbacao[] = [
    { nome: 'ATM Averbação OnLine', url: 'https://averba.com.br/' },
    { nome: 'AverbePorto', url: 'https://www.averbeporto.com.br/index.html?comp=5' },
    { nome: 'Averbei', url: 'https://app.averbei.com.br/login' },
    { nome: 'ELT SEG', url: 'https://eltseg.com.br/' },
    {
        nome: 'Senig',
        url: 'https://portaldocliente.senig.com.br/',
        urlCheck: 'http://portaldocliente.senig.com.br/',
    },
];

const TIMEOUT_MONITOR_MS = 10000;
const TIMEOUT_PORTAL_MS = 9000;
const RETRY_DELAY_MS = 1500;

const HEADERS_PORTAL = {
    'User-Agent': USER_AGENT,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
    'Cache-Control': 'no-cache',
};

// Valores possíveis do campo "status" de cada componente do Monitor Sefaz,
// documentados pelo Instatus (https://instatus.com/help/api) -- qualquer um
// diferente de OPERATIONAL vira alerta.
const TRADUCAO_STATUS: Record<string, string> = {
    UNDERMAINTENANCE: 'em manutenção',
    DEGRADEDPERFORMANCE: 'desempenho degradado',
    PARTIALOUTAGE: 'indisponibilidade parcial',
    MAJOROUTAGE: 'indisponibilidade total',
};

const REGEX_TITULO_ERRO = /\b(500|502|503|504|52[0-6]|bad\s+gateway|service\s+unavailable|internal\s+server\s+error|gateway\s+time-?out|runtime\s+error|em\s+manuten[çc][ãa]o|fora\s+do\s+ar|servi[çc]o\s+indispon[íi]vel|sistema\s+indispon[íi]vel|temporariamente\s+indispon[íi]vel)\b/i;

const REGEX_TEXTO_ERRO = /(service\s+unavailable|bad\s+gateway|gateway\s+time-?out|internal\s+server\s+error|server\s+error\s+in\s+['"]?\/|http\s+error\s+5\d\d|error\s+establishing\s+a\s+database\s+connection|em\s+manuten[çc][ãa]o|fora\s+do\s+ar|servi[çc]o\s+indispon[íi]vel|sistema\s+indispon[íi]vel|temporariamente\s+indispon[íi]vel)/i;

interface ResultadoPortal {
    nome: string;
    url: string;
    ok: boolean;
    http: number | null;
    ms: number;
    motivo: string | null;
    erroTecnico?: string;
}

interface ResultadoServico {
    geral: string;
    detalhes: string | null;
    portais?: ResultadoPortal[];
}

async function fetchComTimeout(url: string, headers: Record<string, string>, timeoutMs: number) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        return await fetch(url, { headers, redirect: 'follow', signal: ctrl.signal });
    } finally {
        clearTimeout(timer);
    }
}

async function buscarStatusSefaz(): Promise<ResultadoServico> {
    const resp = await fetchComTimeout(URL_MONITOR_SEFAZ, { 'User-Agent': USER_AGENT }, TIMEOUT_MONITOR_MS);
    if (!resp.ok) throw new Error(`Monitor Sefaz respondeu ${resp.status}`);
    const dados = await resp.json();
    if (!Array.isArray(dados?.components)) throw new Error('Formato inesperado -- "components" não é uma lista (o monitor pode ter mudado de layout).');

    const problemas: string[] = [];
    for (const c of dados.components) {
        if (!c || !c.status || c.status === 'OPERATIONAL') continue;
        const local = c.group?.name ? `${c.group.name} — ${c.name}` : c.name;
        problemas.push(`${local}: ${TRADUCAO_STATUS[c.status] || c.status}`);
    }

    return {
        geral: problemas.length > 0 ? 'alerta' : 'ok',
        detalhes: problemas.length > 0 ? problemas.join('\n') : null,
    };
}

async function buscarStatusAntt(): Promise<ResultadoServico> {
    const resp = await fetchComTimeout(URL_MONITOR_ANTT, { 'User-Agent': USER_AGENT }, TIMEOUT_MONITOR_MS);
    if (!resp.ok) throw new Error(`CIOT Online respondeu ${resp.status}`);
    const html = await resp.text();

    // Selo de status embutido no rodapé de toda página do site (conferido ao
    // vivo em 30/09/2026): <span class="status-pill-label">Operando</span>.
    const match = html.match(/class="status-pill-label">([^<]+)<\/span>/i);
    if (!match) throw new Error('Selo de status não encontrado -- layout do CIOT Online pode ter mudado.');
    const label = match[1].trim();

    const geral = /operando/i.test(label) ? 'ok' : 'alerta';
    return {
        geral,
        detalhes: geral === 'alerta' ? `ANTT (via health-check da CIOT Online contra a base da ANTT): ${label}` : null,
    };
}

function descreverHttp(status: number, cfMitigated: string | null): string {
    if (status === 500) return 'erro interno do servidor (HTTP 500)';
    if (status === 502) return 'erro de gateway (HTTP 502)';
    if (status === 503) return 'serviço indisponível (HTTP 503)';
    if (status === 504) return 'tempo limite no servidor (HTTP 504)';
    if (status >= 520 && status <= 526) return `erro de conexão com o servidor (HTTP ${status})`;
    if (status === 404) return 'página não encontrada (HTTP 404)';
    if (status === 408) return 'tempo limite na requisição (HTTP 408)';
    if (status === 429) return 'excesso de requisições (HTTP 429)';
    if (status === 403) return cfMitigated ? 'acesso bloqueado por proteção anti-bot (HTTP 403)' : 'acesso negado (HTTP 403)';
    return `respondeu HTTP ${status}`;
}

function analisarCorpoPortal(html: string): string | null {
    if (!html || html.trim().length < 150) {
        return 'página vazia ou incompleta';
    }

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const titulo = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
    if (titulo && REGEX_TITULO_ERRO.test(titulo)) {
        return `página de erro/manutenção ("${titulo.slice(0, 80)}")`;
    }

    // Remove comentários, scripts e estilos antes de procurar mensagens de
    // indisponibilidade, para não dar falso positivo com textos dentro de JS.
    const textoVisivel = html
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (REGEX_TEXTO_ERRO.test(textoVisivel)) {
        return 'portal exibindo mensagem de erro ou manutenção';
    }

    return null;
}

async function tentarPortalAverbacao(portal: PortalAverbacao, urlAlvo = portal.urlCheck || portal.url): Promise<ResultadoPortal> {
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_PORTAL_MS);
    try {
        const resp = await fetch(urlAlvo, {
            headers: HEADERS_PORTAL,
            redirect: 'follow',
            signal: ctrl.signal,
        });
        const ms = Date.now() - t0;

        if (!resp.ok) {
            await resp.body?.cancel().catch(() => {});
            return {
                nome: portal.nome,
                url: portal.url,
                ok: false,
                http: resp.status,
                ms,
                motivo: descreverHttp(resp.status, resp.headers.get('cf-mitigated')),
            };
        }

        const html = await resp.text();
        const problema = analisarCorpoPortal(html);
        if (problema) {
            return {
                nome: portal.nome,
                url: portal.url,
                ok: false,
                http: resp.status,
                ms: Date.now() - t0,
                motivo: problema,
            };
        }

        return {
            nome: portal.nome,
            url: portal.url,
            ok: true,
            http: resp.status,
            ms: Date.now() - t0,
            motivo: null,
        };
    } catch (e) {
        const ms = Date.now() - t0;
        const abortado = ctrl.signal.aborted || (e instanceof DOMException && e.name === 'AbortError');
        const msgErro = e instanceof Error ? e.message : String(e);
        console.warn(`[status-sefaz] averbacao (${portal.nome} -> ${urlAlvo}):`, msgErro);
        return {
            nome: portal.nome,
            url: portal.url,
            ok: false,
            http: null,
            ms,
            motivo: abortado
                ? `tempo limite excedido (>${Math.round(TIMEOUT_PORTAL_MS / 1000)}s)`
                : 'não foi possível conectar ao portal',
            erroTecnico: msgErro,
        };
    } finally {
        clearTimeout(timer);
    }
}

async function verificarPortalAverbacao(portal: PortalAverbacao): Promise<ResultadoPortal> {
    const urlPrincipal = portal.urlCheck || portal.url;
    const primeira = await tentarPortalAverbacao(portal, urlPrincipal);
    if (primeira.ok) return primeira;

    // 1 nova tentativa rápida para evitar falso alarme por oscilação momentânea de rede.
    await new Promise((res) => setTimeout(res, RETRY_DELAY_MS));
    const segunda = await tentarPortalAverbacao(portal, urlPrincipal);
    if (segunda.ok) return segunda;

    // Se o portal usa urlCheck alternativo (ex.: HTTP para contornar TLS legado)
    // e falhou por conexão, testa a URL HTTPS original como fallback futuro.
    if (portal.urlCheck && portal.urlCheck !== portal.url && segunda.http === null) {
        const fallback = await tentarPortalAverbacao(portal, portal.url);
        if (fallback.ok) return fallback;
    }

    return segunda;
}

async function buscarStatusAverbacao(): Promise<ResultadoServico> {
    const portais = await Promise.all(PORTAIS_AVERBACAO.map(verificarPortalAverbacao));
    const problemas = portais
        .filter((p) => !p.ok)
        .map((p) => `${p.nome}: ${p.motivo || 'instabilidade detectada'}`);

    return {
        geral: problemas.length > 0 ? 'alerta' : 'ok',
        detalhes: problemas.length > 0 ? problemas.join('\n') : null,
        portais,
    };
}

Deno.serve(async (_req) => {
    const sb = createClient(
        Deno.env.get('SUPABASE_URL')!,
        Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const buscas: Array<['sefaz' | 'antt' | 'averbacao', () => Promise<ResultadoServico>]> = [
        ['sefaz', buscarStatusSefaz],
        ['antt', buscarStatusAntt],
        ['averbacao', buscarStatusAverbacao],
    ];

    const resultados: Record<string, unknown> = {};
    const erros: string[] = [];

    // Executa os três serviços em paralelo para manter a resposta bem abaixo
    // do timeout de 30s do cron job, mesmo quando algum portal demorar a responder.
    await Promise.all(buscas.map(async ([servico, buscar]) => {
        try {
            const r = await buscar();
            const { error } = await sb.from('StatusServicos').upsert({
                servico,
                geral: r.geral,
                detalhes: r.detalhes,
                atualizado_em: new Date().toISOString(),
                atualizado_por: null, // sempre automático nos três serviços
            });
            if (error) throw error;
            resultados[servico] = r;
        } catch (e) {
            // Erro de leitura/gravação de UM serviço não afeta os outros, e NÃO
            // sobrescreve o último status válido salvo desse serviço -- só
            // reporta a falha, pra não mostrar "alerta" falso por causa de
            // uma instabilidade momentânea de rede ou mudança de layout.
            console.error(`[status-sefaz] ${servico}:`, e);
            erros.push(`${servico}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }));

    const status = erros.length === buscas.length ? 500 : 200; // 500 só se TODOS falharem
    return new Response(JSON.stringify({ ok: erros.length === 0, resultados, erros }), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
});
