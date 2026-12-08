/* js/app/horario-status.js — Saudação por horário de Brasília e selos Status SEFAZ / ANTT / Averbação. */
// ═══════════════════════════════════════════════════════════
//  SAUDAÇÃO POR HORÁRIO DE BRASÍLIA (GMT-3)
// ═══════════════════════════════════════════════════════════
function obterHoraBrasilia() {
    const agora = new Date();
    const offsetBrasilia = -3;
    const utc = agora.getTime() + (agora.getTimezoneOffset() * 60000);
    return new Date(utc + (3600000 * offsetBrasilia));
}
function getBrasiliaTimestamp() {
    // Subtrai 3h do UTC para obter horário de Brasília, grava com Z (sem offset)
    // Supabase armazena e exibe 14:30 em vez de 17:30 UTC no painel
    const h = new Date(new Date().getTime() - 3 * 3600000);
    const p = n => String(n).padStart(2, '0');
    const ms = String(h.getUTCMilliseconds()).padStart(3, '0');
    return `${h.getUTCFullYear()}-${p(h.getUTCMonth()+1)}-${p(h.getUTCDate())}T${p(h.getUTCHours())}:${p(h.getUTCMinutes())}:${p(h.getUTCSeconds())}.${ms}Z`;
}
function obterSaudacao() {
    const hora = obterHoraBrasilia().getHours();
    const diaSemana = obterHoraBrasilia().getDay();
    const diasSemana = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
    let saudacao = '', emoji = '';
    if (hora >= 5 && hora < 12) { saudacao = 'Bom dia'; emoji = '☀️'; }
    else if (hora >= 12 && hora < 18) { saudacao = 'Boa tarde'; emoji = '🌤️'; }
    else if (hora >= 18 && hora < 23) { saudacao = 'Boa noite'; emoji = '🌙'; }
    else { saudacao = 'Boa madrugada'; emoji = '🌜'; }
    if (diaSemana === 0 || diaSemana === 6) { emoji = '🌟'; }
    return { saudacao, emoji, hora, diaSemana: diasSemana[diaSemana], dataCompleta: obterHoraBrasilia().toLocaleDateString('pt-BR', { weekday:'long', day:'2-digit', month:'long', hour:'2-digit', minute:'2-digit', timeZone:'America/Sao_Paulo' }) };
}
function obterContextoHorario() { const info = obterSaudacao(); return `📅 Hoje é ${info.diaSemana}, ${info.dataCompleta} (Horário de Brasília). ${info.emoji} ${info.saudacao}!`; }
function atualizarBadgeHorario() { const badge = document.getElementById('horarioBadge'); if (badge) { const info = obterSaudacao(); badge.textContent = `${info.emoji} Brasília • ${info.dataCompleta}`; } }
atualizarBadgeHorario(); setInterval(atualizarBadgeHorario, 60000);

// ═══════════════════════════════════════════════════════════
//  STATUS SEFAZ / ANTT / AVERBAÇÃO (badges no cabeçalho)
// ═══════════════════════════════════════════════════════════
// Todos preenchidos automaticamente pela mesma Edge Function agendada no Supabase (a cada 5
// minutos), do lado do servidor -- direto do navegador esbarraria em CORS/bloqueio de rede nas
// fontes. SEFAZ lê o Monitor Sefaz da Webmania; ANTT lê o selo de status da CIOT Online
// (health-check deles direto na base da ANTT); Averbação verifica a disponibilidade dos 5 portais
// de averbação integrados ao sistema. Todos lêem/gravam na mesma tabela "StatusServicos"
// (1 linha por serviço).
const _STATUS_SERVICOS_META = {
    sefaz:     { elId: 'statusSefazBadge',     nome: 'SEFAZ' },
    antt:      { elId: 'statusAnttBadge',      nome: 'ANTT' },
    averbacao: { elId: 'statusAverbacaoBadge', nome: 'Averbação' },
};
const _PORTAIS_AVERBACAO = [
    { nome: 'ATM Averbação OnLine', url: 'https://averba.com.br/' },
    { nome: 'AverbePorto',          url: 'https://www.averbeporto.com.br/index.html?comp=5' },
    { nome: 'Averbei',              url: 'https://app.averbei.com.br/login' },
    { nome: 'ELT SEG',              url: 'https://eltseg.com.br/' },
    { nome: 'Senig',                url: 'https://portaldocliente.senig.com.br/' },
];
let _statusServicos = { sefaz: null, antt: null, averbacao: null };
let _statusDocClickHandler = null;

async function _statusCarregar() {
    try {
        const { data, error } = await sb.from('StatusServicos').select('*');
        if (error) throw error;
        (data || []).forEach(row => { _statusServicos[row.servico] = row; });
    } catch (e) { console.warn('[status] Falha ao carregar status SEFAZ/ANTT/Averbação:', e); }
    _statusRenderBadges();
}
function _statusRenderBadges() {
    Object.entries(_STATUS_SERVICOS_META).forEach(([servico, { elId, nome }]) => {
        const el = document.getElementById(elId);
        if (!el) return;
        const row = _statusServicos[servico];
        el.classList.remove('ok', 'alerta');
        el.textContent = `Status ${nome}`;
        if (!row) { el.title = `Status ${nome} ainda não carregado`; return; }
        if (row.geral === 'alerta') {
            el.classList.add('alerta');
            el.title = `Status ${nome}: instabilidade — clique para detalhes`;
        } else {
            el.classList.add('ok');
            el.title = `Status ${nome}: tudo normal — clique para detalhes`;
        }
    });
}
function _statusFecharCardAtual() {
    document.getElementById('statusServicoCard')?.remove();
    if (_statusDocClickHandler) {
        document.removeEventListener('click', _statusDocClickHandler);
        _statusDocClickHandler = null;
    }
}
function _statusListaPortaisAverbacaoHtml(row) {
    const linhasDetalhes = row && row.geral === 'alerta' && row.detalhes
        ? String(row.detalhes).split(/\r?\n/).map(s => s.trim()).filter(Boolean)
        : [];
    const portalTemProblema = (nome) => {
        const alvo = nome.toLowerCase();
        return linhasDetalhes.some(l => l.toLowerCase().startsWith(alvo + ':') || l.toLowerCase().includes(alvo));
    };
    const algumMapeado = row && row.geral === 'alerta' && _PORTAIS_AVERBACAO.some(p => portalTemProblema(p.nome));

    const itens = _PORTAIS_AVERBACAO.map(p => {
        let corPonto = '#a8a29e';
        let rotulo = '';
        let corRotulo = 'var(--text-muted)';
        let fundo = 'transparent';
        if (row) {
            if (row.geral === 'ok') {
                corPonto = '#22c55e';
                rotulo = 'Operante';
                corRotulo = '#166534';
            } else if (algumMapeado) {
                const instavel = portalTemProblema(p.nome);
                corPonto = instavel ? '#f59e0b' : '#22c55e';
                rotulo = instavel ? 'Instável' : 'Operante';
                corRotulo = instavel ? '#92400e' : '#166534';
                if (instavel) fundo = '#fffbeb';
            }
        }
        return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 6px;border-radius:6px;background:${fundo};">
            <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;">
                <span style="width:7px;height:7px;border-radius:50%;background:${corPonto};flex-shrink:0;"></span>
                <a href="${p.url}" target="_blank" rel="noopener noreferrer" style="color:var(--text);text-decoration:none;font-weight:600;font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'">${escapeHtml(p.nome)}</a>
            </span>
            ${rotulo ? `<span style="font-size:10.5px;font-weight:700;color:${corRotulo};flex-shrink:0;">${rotulo}</span>` : ''}
        </div>`;
    }).join('');

    return `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:2px;">
        <div style="font-size:10.5px;font-weight:700;color:var(--text-muted);margin-bottom:2px;">Portais monitorados</div>
        ${itens}
    </div>`;
}
function _statusAbrirCard(servico) {
    const meta = _STATUS_SERVICOS_META[servico];
    if (!meta) return;
    const existente = document.getElementById('statusServicoCard');
    if (existente) {
        const mesmo = existente.dataset.servico === servico;
        _statusFecharCardAtual();
        if (mesmo) return;
    }

    const row = _statusServicos[servico];
    const nome = meta.nome;
    const card = document.createElement('div');
    card.id = 'statusServicoCard';
    card.dataset.servico = servico;
    card.className = 'pop-card';
    const ancora = document.getElementById(meta.elId);
    const r = ancora ? ancora.getBoundingClientRect() : { left: 16, bottom: 54, width: 0 };
    card.style.cssText = `position:fixed;top:${Math.round(r.bottom + 10)}px;left:${Math.max(12, Math.min(Math.round(r.left), window.innerWidth - 360))}px;z-index:3200;width:min(340px, calc(100vw - 24px));max-width:340px;font-size:12.5px;`;
    const atualizadoTxt = row?.atualizado_em ? new Date(row.atualizado_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';
    const msgOk = servico === 'averbacao'
        ? '✅ Todos os portais de averbação operando normalmente.'
        : '✅ Todos os serviços operando normalmente.';
    const corpoPrincipal = !row
        ? 'Status ainda não carregado.'
        : row.geral === 'ok'
        ? msgOk
        : `⚠️ Instabilidade detectada:<div style="margin-top:6px;padding:8px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;white-space:pre-wrap;font-family:monospace;font-size:11.5px;color:#92400e;">${escapeHtml(row.detalhes || 'Sem detalhes informados.')}</div>`;
    const extraAverbacao = servico === 'averbacao' ? _statusListaPortaisAverbacaoHtml(row) : '';
    card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="font-size:13px;">Status ${nome}</strong>
            <button onclick="_statusFecharCardAtual()" style="border:none;background:none;cursor:pointer;font-size:14px;color:var(--text-muted);">✕</button>
        </div>
        <div>${corpoPrincipal}${extraAverbacao}</div>
        <div style="margin-top:8px;font-size:10.5px;color:var(--text-muted);">Atualizado em: ${atualizadoTxt}</div>
    `;
    document.body.appendChild(card);
    setTimeout(() => {
        _statusDocClickHandler = function (e) {
            if (!card.contains(e.target) && !e.target.closest?.('.status-servico-badge')) {
                _statusFecharCardAtual();
            }
        };
        document.addEventListener('click', _statusDocClickHandler);
    }, 50);
}
// Oculta botões desnecessários quando rodando dentro do Copilot (iframe PiP)
if (window.self !== window.top) {
    document.addEventListener('DOMContentLoaded', function() {
        ['btnCopilotHeader','btnMCPHeader','btnDBEditorHeader','btnLogHeader','statusBadge'].forEach(function(id) {
            var el = document.getElementById(id); if (el) el.style.display = 'none';
        });
        var menuBtn = document.querySelector('.btn-toggle-sidebar');
        if (menuBtn) menuBtn.style.display = 'none';
    });
}
