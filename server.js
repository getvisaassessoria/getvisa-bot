// server.js - VERSÃO FINAL (SEM DUPLICAÇÕES)
console.log('--- 🚀 SERVER.JS INICIADO (VERSÃO FINAL) ---');



// ============================================================
// 1. DEPENDÊNCIAS E CONFIGURAÇÕES INICIAIS
// ============================================================
const express = require('express');
const { Resend } = require('resend');
const cors = require('cors');
const PDFDocument = require('pdfkit');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cron = require('node-cron');
const multer = require('multer');
const auth = require('./middleware/auth');
const app = express();
const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : { emails: { send: async () => { console.log('📧 E-mail desativado (sem RESEND_API_KEY): envio ignorado'); return { data: null, error: null }; } } };
const PORT = process.env.PORT || 10000;
const LINK_PORTAL = 'https://app.getvisa.com.br/meu-processo';
const userTimeouts = new Map(); // 🆕 Controle de Debounce
const session = require('express-session');

function rodapePortal() {
    return `\n\n━━━━━━━━━━━━━━━━━━━━\n` +
           `📊 *Acompanhe seu processo online:*\n` +
           `🔗 ${LINK_PORTAL}\n\n` +
           `_Entre com seu CPF e sua Data de Nascimento_`;
}

// ============================================================
// 2. ESTADO GLOBAL E CONSTANTES
// ============================================================
const userState = new Map(); // { phone: { step, nome, email, tipo, ... } }

const TRIAGEM_STEPS = {
    PERGUNTAR_TIPO: 'perguntar_tipo',
    AGUARDANDO_RESPOSTA: 'aguardando_resposta',
    AGUARDANDO_EMAIL_CLIENTE: 'aguardando_email_cliente',
    AGUARDANDO_NOME_LEAD: 'aguardando_nome_lead',
    AGUARDANDO_EMAIL_LEAD: 'aguardando_email_lead',
    COMPLETO: 'completo'
};

const ETAPAS = {
    formulario_enviado: { id: 'formulario_enviado', label: 'Formulário Enviado', next: 'analise_correcoes', color: '#3498db' },
    analise_correcoes: { id: 'analise_correcoes', label: 'Análise e Correções', next: 'abertura_processo', color: '#f39c12' },
    abertura_processo: { id: 'abertura_processo', label: 'Abertura do Processo', next: 'boleto_emitido', color: '#8e44ad' },
    boleto_emitido: { id: 'boleto_emitido', label: 'Boleto Emitido', next: 'boleto_pago', color: '#e67e22' },
    boleto_pago: { id: 'boleto_pago', label: 'Boleto Pago', next: 'agendamento_realizado', color: '#27ae60' },
    agendamento_realizado: { id: 'agendamento_realizado', label: 'Agendamento Realizado', next: 'treinamento_realizado', color: '#2980b9' },
    treinamento_agendado: { id: 'treinamento_agendado', label: '🎯 Treinamento Agendado', next: 'treinamento_realizado', color: '#6366f1' },
    treinamento_realizado: { id: 'treinamento_realizado', label: 'Treinamento Concluído', next: 'entrevista_realizada', color: '#8e44ad' },
    entrevista_realizada: { id: 'entrevista_realizada', label: '🎤 Entrevista Realizada', next: null, color: '#2c3e50' },
    visto_aprovado: { id: 'visto_aprovado', label: '✅ Visto Aprovado', next: 'passaporte_retornado', color: '#16a34a' },
    passaporte_retornado: { id: 'passaporte_retornado', label: '📦 Passaporte disponível para retirada/entrega', next: null, color: '#2ecc71' },
    visto_recusado: { id: 'visto_recusado', label: '❌ Visto Recusado', next: null, color: '#ef4444' }
};

const RADIO_MAPPING = {
    'one': 'Sim', 'two': 'Não',
    'radio-28': { 'one': 'Turismo/negocio (B1/B2)', 'two': 'Estudos', 'Outros': 'Outros' },
    'radio-3': { 'one': 'Masculino', 'two': 'Feminino' },
    'select-4': { 'one': 'Casado(a)', 'two': 'Solteiro(a)', 'Uniao-estavel': 'Uniao estavel', 'Viuvo(a)': 'Viuvo(a)', 'Divorciado(a)': 'Divorciado(a)' },
    'radio-6': { 'one': 'Eu mesmo', 'two': 'Outra pessoa' },
    'radio-7': { 'one': 'Sim', 'two': 'Não' },
    'radio-8': { 'one': 'Sim', 'two': 'Não' },
    'radio-23': { 'one': 'Sim', 'two': 'Não' },
    'radio-29': { 'one': 'Sim', 'two': 'Não' },
    'radio-30': { 'one': 'Sim', 'two': 'Não' },
    'radio-33': { 'one': 'Sim', 'two': 'Não' },
    'radio-27': { 'Profissional': 'Profissional', 'Estudante': 'Estudante', 'Aposentado': 'Aposentado', 'Outra': 'Outra' },
    'radio-17': { 'one': 'Sim', 'two': 'Não' },
    'radio-18': { 'one': 'Sim', 'two': 'Não' },
    'radio-19': { 'one': 'Sim', 'two': 'Não' },
    'radio-20': { 'one': 'Sim', 'two': 'Não' },
    'radio-14': { 'one': 'Sim', 'two': 'Não' },
    'radio-15': { 'one': 'Sim', 'two': 'Não' },
    'radio-16': { 'one': 'Sim', 'two': 'Não' },
    'radio-26': { 'one': 'Sim', 'two': 'Não' },
    'radio-planos': { 'one': 'Sim', 'two': 'Não' },
    'radio-9': { 'one': 'Sim', 'two': 'Não, e diferente' },
    'radio-10': { 'one': 'Sim', 'two': 'Não' },
    'radio-11': { 'one': 'Sim', 'two': 'Não' },
    'radio-12': { 'one': 'Sim', 'two': 'Não' },
    'radio-outra-nac': { 'one': 'Sim', 'two': 'Não' },
    'radio-residente': { 'one': 'Sim', 'two': 'Não' },
    'spouse-address-same': { 'one': 'Mesmo que o meu', 'two': 'Diferente' },
    'ex-address-same': { 'one': 'Mesmo que o meu', 'two': 'Diferente' },
    'falecido-address-same': { 'one': 'Mesmo que o meu', 'two': 'Diferente' },
    'radio-visto-negado': { 'one': 'Sim', 'two': 'Não' },
    'radio-entrada-negada': { 'one': 'Sim', 'two': 'Não' },
    'radio-deportado': { 'one': 'Sim', 'two': 'Não' }
};
const DATE_FIELDS = [
    'text-5','text-21','text-35','text-66','text-67','text-69',
    'text-61','text-62','spouse-dob','data_casamento_div',
    'data_divorcio','data_falecimento','text-50','text-44',
    'text-45','military_date_from','military_date_to','antecedentes_data'
];
const SPAM_DOMAINS = ['tempmail','mailinator','10minutemail','guerrillamail','throwaway','fake','spam'];

const FEATURES = {
    SISTEMA_ETAPAS: { ativo: true, notificar_cliente: true, auto_avancar: true }
};

// ============================================================
// 3. CONFIGURAÇÃO DO SUPABASE
// ============================================================
let supabaseUrl = process.env.SUPABASE_URL || '';
supabaseUrl = supabaseUrl.replace(/\/rest\/v1.*$/, '').replace(/\/+$/, '');
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

if (!supabaseUrl || !supabaseKey) {
    console.warn('⚠️ SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY não configurados.');
}
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;
console.log(`✅ URL do Supabase: ${supabaseUrl || 'NÃO CONFIGURADO'}`);
console.log(`✅ Cliente Supabase: ${supabase ? 'INICIALIZADO' : 'NÃO DISPONÍVEL'}`);

const ADMIN_API_KEY = process.env.ADMIN_API_KEY;
if (!ADMIN_API_KEY) {
    console.error('❌ ADMIN_API_KEY não definida. Encerrando.');
    process.exit(1);
}


// ============================================================
// 4. MIDDLEWARES E CONFIGURAÇÕES EXPRESS
// ============================================================
app.use(cors());

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

const sessionSecret = process.env.SESSION_SECRET;

if (!sessionSecret || sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET ausente ou menor que 32 caracteres.');
}

// Necessário quando a aplicação recebe tráfego HTTPS por um proxy, como no Railway.
app.set('trust proxy', 1);

app.use(session({
    name: 'getvisa.sid',
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 8 * 60 * 60 * 1000
    }
}));

app.use(auth.logAcesso);


const uploadMemory = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (file.mimetype === 'application/pdf') {
            cb(null, true);
        } else {
            cb(new Error('Apenas arquivos PDF são permitidos'));
        }
    }
});

console.log('✅ Multer configurado com memoryStorage');

const publicPath = path.join(__dirname, 'public');

if (!fs.existsSync(publicPath)) {
    fs.mkdirSync(publicPath, { recursive: true });
}

const paginasAdmin = new Set([
    '/dashboard.html',
    '/dashboard-novo.html',
    '/painel-clientes.html',
    '/painel-reenvios.html',
    '/painel-solicitacoes.html',
    '/upload-casv-pdf.html'
]);

app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    let caminho;
    try {
        caminho = decodeURIComponent(req.path);
    } catch {
        return res.sendStatus(400);
    }

    if (!paginasAdmin.has(caminho)) return next();

    return auth.verificarAdmin(req, res, () =>
        res.sendFile(path.join(publicPath, caminho.slice(1)))
    );
});


app.use(express.static(publicPath));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));



// ============================================================
// PORTAL DO CLIENTE — Helpers
// ============================================================

// Rate limit (memória — reseta a cada redeploy, suficiente pro MVP)
const tentativasLogin = new Map();
const MAX_TENTATIVAS_LOGIN = 10;
const JANELA_RATE_LIMIT_MS = 15 * 60 * 1000; // 15 min

function rateLimitLogin(req, res, next) {
    const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim()
            || req.socket?.remoteAddress
            || 'desconhecido';
    
    const agora = Date.now();
    const registro = tentativasLogin.get(ip);
    
    if (registro && (agora - registro.primeira) > JANELA_RATE_LIMIT_MS) {
        tentativasLogin.delete(ip);
    }
    
    const atual = tentativasLogin.get(ip);
    if (atual && atual.tentativas >= MAX_TENTATIVAS_LOGIN) {
        const restante = Math.ceil((JANELA_RATE_LIMIT_MS - (agora - atual.primeira)) / 60000);
        console.log(`🚫 Rate limit login portal: ${ip}`);
        return res.status(429).json({
            success: false,
            message: `Muitas tentativas. Aguarde ${restante} minuto(s).`
        });
    }
    
    req._ipPortal = ip;
    next();
}

function registrarFalhaLogin(ip) {
    const agora = Date.now();
    const atual = tentativasLogin.get(ip);
    if (!atual) tentativasLogin.set(ip, { tentativas: 1, primeira: agora });
    else atual.tentativas++;
}

function limparTentativasLogin(ip) {
    tentativasLogin.delete(ip);
}

const tentativasPedidoTreinamento = new Map();
const LIMITE_PEDIDO_TREINAMENTO = 5;
const JANELA_PEDIDO_TREINAMENTO_MS = 15 * 60 * 1000;

function limitarPedidoTreinamento(req, res, next) {
    const ip = req.ip || req.socket?.remoteAddress || 'desconhecido';
    const agora = Date.now();
    let registro = tentativasPedidoTreinamento.get(ip);
    if (!registro || agora - registro.inicio >= JANELA_PEDIDO_TREINAMENTO_MS) {
        registro = { inicio: agora, tentativas: 0 };
    }
    if (registro.tentativas >= LIMITE_PEDIDO_TREINAMENTO) {
        return res.status(429).json({ success: false, message: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
    }
    registro.tentativas += 1;
    tentativasPedidoTreinamento.set(ip, registro);
    next();
}

function gerarTokenPortal() {
    return require('crypto').randomBytes(32).toString('hex');
}



// ============================================================
// 5. FUNÇÕES AUXILIARES GERAIS
// ============================================================




function limparTelefone(telefone) {
    if (!telefone) return null;
    const str = telefone.toString().trim();

    // 🆕 Detecta sufixo virtual (ex: 21975524127-01 pra dependentes/família)
    const match = str.match(/^(\d{10,13})-(\d{1,3})$/);
    if (match) {
        let base = match[1];
        const sufixo = match[2];
        // Remove DDI 55 se presente
        if (base.startsWith('55') && base.length > 11) base = base.substring(2);
        
        // 🆕 Adiciona o 9º dígito se for celular antigo (10 dígitos)
        if (base.length === 10) base = base.substring(0, 2) + '9' + base.substring(2);
        
        return base + '-' + sufixo;
    }

    // Telefone normal (sem sufixo)
    let limpo = str.replace(/\D/g, '');
    if (limpo.startsWith('55') && limpo.length > 10) limpo = limpo.substring(2);
    
    // 🆕 Adiciona o 9º dígito se for celular antigo (10 dígitos)
    if (limpo.length === 10) limpo = limpo.substring(0, 2) + '9' + limpo.substring(2);
    
    return limpo;
}

// ============================================================
// Helper: próximo sufixo familiar disponível
// Ex: base 21991828052 com -01 e -02 já usados → retorna "03"
// ============================================================
async function proximoSufixoFamiliar(telefoneBase) {
    const base = String(telefoneBase).replace(/-\d+$/, '').replace(/\D/g, '');

    const { data, error } = await supabase
        .from('clientes')
        .select('telefone_vinculacao')
        .like('telefone_vinculacao', `${base}%`);

    if (error) throw error;

    let maior = 0;
    for (const row of (data || [])) {
        const tv = String(row.telefone_vinculacao || '');
        const m = tv.match(/^(\d+)-(\d+)$/);
        if (!m) continue;
        if (m[1] !== base) continue;
        const n = parseInt(m[2], 10);
        if (!isNaN(n) && n > maior) maior = n;
    }

    // Também considera sufixos já gravados na coluna telefone
    const { data: dataTel, error: errorTel } = await supabase
        .from('clientes')
        .select('telefone')
        .like('telefone', `${base}-%`);
    if (errorTel) throw errorTel;
    for (const row of (dataTel || [])) {
        const m2 = String(row.telefone || '').match(/^(\d+)-(\d+)$/);
        if (!m2 || m2[1] !== base) continue;
        const n2 = parseInt(m2[2], 10);
        if (!isNaN(n2) && n2 > maior) maior = n2;
    }

    return String(maior + 1).padStart(2, '0');
}


// 🆕 Extrai o número REAL (sem sufixo virtual) pra envio de WhatsApp
function telefoneReal(telefone) {
    const limpo = limparTelefone(telefone);
    if (!limpo) return null;
    return limpo.split('-')[0];
}

function formatarTelefone(telefone) {
    if (!telefone) return null;
    const numeros = telefone.toString().replace(/\D/g, '');
    if (numeros.length === 11) {
        return '(' + numeros.substring(0,2) + ') ' + numeros.substring(2,7) + '-' + numeros.substring(7,11);
    }
    if (numeros.length === 10) {
        return '(' + numeros.substring(0,2) + ') ' + numeros.substring(2,6) + '-' + numeros.substring(6,10);
    }
    return telefone;
}

function getRandomMessage(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function validarNome(nome) {
    if (!nome || nome.trim().length < 2 || nome.trim().length > 100) return false;
    const regex = /^[a-zA-ZÀ-ÿ\s'-]+$/;
    if (!regex.test(nome.trim())) return false;
    if (/^\d+$/.test(nome.trim().replace(/\s/g,''))) return false;
    const invalidas = ['sim','nao','ok','yes','no','teste','oi','ola'];
    if (invalidas.includes(nome.trim().toLowerCase())) return false;
    return true;
}

function formatarNome(nome) {
    return nome.trim().toLowerCase().split(' ')
        .map(p => p.length <= 2 ? p.toLowerCase() : p.charAt(0).toUpperCase() + p.slice(1))
        .join(' ');
}

function getServiceName(service) {
    const names = {
        'visto_americano': 'Visto Americano',
        'visto_canadense': 'Visto Canadense',
        'visto_australiano': 'Visto Australiano',
        'eta_uk': 'eTA UK',
        'eta_canadense': 'eTA Canadense',
        'passaporte': 'Passaporte'
    };
    return names[service] || 'Servico';
}

function formatDateToBrazilian(dateString) {
    if (!dateString) return null;
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(dateString)) return dateString;
    const match = dateString.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) return match[3] + '/' + match[2] + '/' + match[1];
    const date = new Date(dateString);
    if (!isNaN(date.getTime())) {
        const day = String(date.getDate()).padStart(2,'0');
        const month = String(date.getMonth()+1).padStart(2,'0');
        return day + '/' + month + '/' + date.getFullYear();
    }
    return dateString;
}

function formatValue(fieldName, value) {
    if (value === undefined || value === null || value === '') return null;
    if (DATE_FIELDS.includes(fieldName)) {
        const f = formatDateToBrazilian(value);
        if (f) return f;
    }
    if (Array.isArray(value)) {
        if (value.length === 0) return null;
        return value.map(v => {
            if (RADIO_MAPPING[fieldName] && RADIO_MAPPING[fieldName][v]) return RADIO_MAPPING[fieldName][v];
            if (RADIO_MAPPING[v]) return RADIO_MAPPING[v];
            return v;
        }).join(', ');
    }
    if (RADIO_MAPPING[fieldName] && RADIO_MAPPING[fieldName][value]) return RADIO_MAPPING[fieldName][value];
    if (RADIO_MAPPING[value]) return RADIO_MAPPING[value];
    return value;
}

function isSpamData(dados) {
    const nome = dados.nome || dados.nome_cliente || dados.full_name || '';
    const telefone = dados.telefone || dados.whatsapp || dados.telefone_whatsapp || '';
    const email = dados.email || '';
    if (/^[a-z]{10,}$/i.test(nome)) return true;
    if (/[bcdfghjklmnpqrstvwxyz]{4,}/i.test(nome)) return true;
    if (nome.length > 0 && nome.length < 3) return true;
    if (telefone && /[a-zA-Z]/.test(telefone)) return true;
    const telLimpo = (telefone || '').toString().replace(/\D/g,'');
    if (telLimpo.length > 0 && telLimpo.length < 10) return true;
    if (telLimpo && /^(\d)\1+$/.test(telLimpo)) return true;
    for (const d of SPAM_DOMAINS) {
        if (email.toLowerCase().includes(d)) return true;
    }
    if (email && (!email.includes('@') || email.split('@').length !== 2)) return true;
    return false;
}

function obterNomeExibicao(nome) {
    const n = String(nome || '').trim();
    if (!n || n.toLowerCase() === 'cliente') return 'Cliente';
    return n.split(' ')[0];
}

// ============================================================
// 6. FUNÇÕES DE WHATSAPP (Z-API)
// ============================================================
async function enviarWhatsApp(telefone, mensagem, isNotificacao = false) {
    try {
        // 🧪 Modo teste: não envia WhatsApp real
        if (process.env.DISABLE_WHATSAPP === 'true') {
            console.log(`🧪 [TESTE] WhatsApp bloqueado para ${telefone}: ${mensagem.substring(0, 80)}...`);
            return true;
        }

        if (isNotificacao) {
            const pode = await clientePodeReceberNotificacoes(telefone);
            if (!pode) {
                console.log(`🔇 Notificação bloqueada para ${telefone}`);
                return false;
            }
        }
        const instance = process.env.ZAPI_INSTANCE;
        const token = process.env.ZAPI_TOKEN;
        const clientToken = process.env.ZAPI_CLIENT_TOKEN;
        if (!instance || !token) {
            console.error('❌ Z-API não configurada.');
            console.warn('📨 WhatsApp não enviado: integração sem configuração.');
            return false;
        }

        // 🆕 Usa telefone REAL (remove sufixo virtual -01, -02, etc)
        const telReal = telefoneReal(telefone) || telefone;
        const telefoneLimpo = telReal.toString().replace(/\D/g,'');
        const telefoneFormatado = telefoneLimpo.startsWith('55') ? telefoneLimpo : '55' + telefoneLimpo;

        const url = `https://api.z-api.io/instances/${instance}/token/${token}/send-text`;
        const headers = { 'Content-Type': 'application/json' };
        if (clientToken) headers['Client-Token'] = clientToken;
        const response = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify({ phone: telefoneFormatado, message: mensagem })
        });
        if (!response.ok) {
            const errorText = await response.text();
            console.error(`❌ Erro Z-API (${response.status}):`, errorText);
            return false;
        }
        const data = await response.json();
        console.log('✅ Mensagem enviada com sucesso:', data);
        return true;
    } catch (error) {
        console.error('❌ Erro ao enviar WhatsApp:', error);
        return false;
    }
}

async function enviarPDFWhatsApp(telefone, pdfBuffer, nomeCliente, nomeArquivo) {
    try {
        const instance = process.env.ZAPI_INSTANCE;
        const token = process.env.ZAPI_TOKEN;
        const clientToken = process.env.ZAPI_CLIENT_TOKEN;
        if (!instance || !token) return false;

        // 🆕 Usa telefone REAL (remove sufixo virtual -01, -02, etc)
        const telReal = telefoneReal(telefone) || telefone;
        const telefoneLimpo = telReal.toString().replace(/\D/g,'');
        const telefoneFormatado = telefoneLimpo.startsWith('55') ? telefoneLimpo : '55' + telefoneLimpo;

        const base64PDF = pdfBuffer.toString('base64');
        const url = `https://api.z-api.io/instances/${instance}/token/${token}/send-document`;
        const headers = { 'Content-Type': 'application/json' };
        if (clientToken) headers['Client-Token'] = clientToken;

        const response = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                phone: telefoneFormatado,
                document: base64PDF,
                fileName: nomeArquivo || `DS160_${nomeCliente || 'cliente'}.pdf`,
                mimeType: 'application/pdf'
            })
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error(`❌ Erro Z-API PDF (${response.status}):`, errorText);
            return false;
        }

        console.log(`✅ PDF enviado por WhatsApp com sucesso para ${telefoneFormatado}`);
        return true;
    } catch (error) {
        console.error('❌ Erro ao enviar PDF por WhatsApp:', error);
        return false;
    }
}

async function clientePodeReceberNotificacoes(telefone) {
    try {
        // 🆕 Usa telefone REAL (remove sufixo virtual)
        const telReal = telefoneReal(telefone) || telefone;
        const { data, error } = await supabase
            .from('clientes')
            .select('tipo_contato, silenciar_bot, silenciar_notificacoes')
            .eq('telefone', telReal)
            .maybeSingle();
        if (error || !data) return true;
        if (data.tipo_contato === 'contato_pessoal' || data.silenciar_bot === true || data.silenciar_notificacoes === true) {
            console.log(`🔇 Notificação bloqueada para ${telefone} (tipo=${data.tipo_contato}, bot=${data.silenciar_bot}, notif=${data.silenciar_notificacoes})`);
            return false;
        }
        return true;
    } catch (error) {
        return true;
    }
}

// ============================================================
// 7. FUNÇÕES DE GERENCIAMENTO DE CLIENTES E ETAPAS
// ============================================================
async function atualizarStatusCliente(telefone, novoStatus, dadosAdicionais = {}, options = {}) {
    try {
        const updateData = { status: novoStatus, updated_at: new Date().toISOString(), ...dadosAdicionais };
        const { data, error } = await supabase
            .from('clientes')
            .update(updateData)
            .eq('telefone', telefone)
            .select()
            .single();
        if (error) {
            console.error(`❌ Erro ao atualizar status para ${novoStatus}:`, error);
            return { success: false, error };
        }
        console.log(`✅ Status atualizado para "${novoStatus}" para ${telefone}`);

        // 🆕 Sincroniza etapas_processo (portal do cliente lê daqui)
        const mapaStatusParaEtapa = {
            'lead': 'formulario_enviado',
            'formulario_solicitado': 'formulario_enviado',
            'formulario_enviado': 'formulario_enviado',
            'em_analise': 'analise_correcoes',
            'analise_correcoes': 'analise_correcoes',
            'processo_aberto': 'abertura_processo',
            'boleto_emitido': 'boleto_emitido',
            'boleto_pago': 'boleto_pago',
            'agendado_casv': 'agendamento_realizado',
            'agendamento_realizado': 'agendamento_realizado',
            'treinamento_agendado': 'treinamento_agendado',   // 🆕 (entre agendamento_realizado e treinamento_realizado)
            'treinamento_realizado': 'treinamento_realizado',
            'agendado_entrevista': 'agendamento_realizado',
            'entrevista_realizada': 'entrevista_realizada',
            'visto_aprovado': 'visto_aprovado',
            'visto_recusado': 'visto_recusado',
            'passaporte_retornado': 'passaporte_retornado'
        };

        const etapaEquivalente = mapaStatusParaEtapa[novoStatus];
                if (etapaEquivalente) {
            try {
                // 1) Busca o ID do cliente (id_cliente é NOT NULL na tabela)
                const { data: clienteEtapa, error: cliErr } = await supabase
                    .from('clientes')
                    .select('id')
                    .eq('telefone', telefone)
                    .maybeSingle();

                if (cliErr || !clienteEtapa) {
                    console.error('❌ Cliente não encontrado pra sync etapas:', telefone, cliErr);
                } else {
                    // 2) Faz o upsert preenchendo id_cliente e cliente_id
                    const { data: upsertData, error: upsertError } = await supabase
                        .from('etapas_processo')
                        .upsert({
                            cliente_telefone: telefone,
                            id_cliente: clienteEtapa.id,   // NOT NULL obrigatório
                            cliente_id: clienteEtapa.id,   // FK correta
                            etapa_atual: etapaEquivalente,
                            data_atualizacao: new Date().toISOString(),
                            updated_at: new Date().toISOString()
                        }, { onConflict: 'cliente_telefone' })
                        .select(); // 👈 força o retorno pra podermos checar o erro

                    // 3) Checa o erro de verdade (não mente mais no log)
                    if (upsertError) {
                        console.error('❌ Erro REAL no upsert etapas_processo:', upsertError);
                    } else {
                        console.log(`✅ etapas_processo sincronizada: ${etapaEquivalente}`, upsertData);
                    }
                }
            } catch (syncError) {
                console.error('❌ Erro inesperado no sync etapas_processo:', syncError);
            }
        }

        if (options.enviarNotificacao !== false) {
            await enviarNotificacaoStatus(telefone, novoStatus, data.nome);
        }
        return { success: true, data };
    } catch (error) {
        console.error('❌ Erro ao atualizar status:', error);
        return { success: false, error };
    }
}

async function enviarNotificacaoStatus(telefone, status, nome) {
    try {
        // 🆕 BLINDAGEM: Nunca envia mensagem automática para visto recusado
        // (A equipe faz a comunicação por telefone para humanizar o momento)
        if (status === 'visto_recusado') {
            console.log(`🤫 Notificação automática de "visto_recusado" bloqueada para ${telefone} (comunicação manual).`);
            return;
        }

        // 🆕 BLINDAGEM: Busca o cliente no banco para checar silenciamento antes de enviar
        const { data: clienteNotif } = await supabase
            .from('clientes')
            .select('silenciar_bot, tipo_contato')
            .eq('telefone', telefone)
            .maybeSingle();

        if (clienteNotif && (clienteNotif.silenciar_bot === true || clienteNotif.tipo_contato === 'contato_pessoal')) {
            console.log(`🔇 Notificação bloqueada para ${telefone} (flag=${clienteNotif.silenciar_bot}, tipo=${clienteNotif.tipo_contato})`);
            return;
        }

        const mensagens = {
            'lead': `👋 Olá ${nome}!\n\nQue bom ter você por aqui! Seu cadastro foi iniciado com sucesso ✅\n\n📌 Em breve enviaremos o link do formulário DS-160 pra começarmos seu processo.\n\n💡 *Dica:* tenha seu passaporte em mãos quando o link chegar!`,
            'formulario_solicitado': `📋 Olá ${nome}!\n\nO link do formulário DS-160 foi enviado pra você 📲\n\n⚠️ *Preencha com atenção* e confira cada dado antes de enviar — essas informações vão direto pro consulado americano.\n\n✨ Quando você enviar, o sistema avisa nossa equipe automaticamente. Não precisa fazer mais nada!`,
            'formulario_enviado': `✅ Olá ${nome}!\n\nRecebemos seu formulário DS-160 com sucesso! 🎉\n\n🔍 Nossa equipe já iniciou a revisão dos dados pra garantir que esteja tudo certo antes de seguir pra próxima etapa.\n\n📌 Se identificarmos qualquer ponto que precise da sua ajuda, entraremos em contato por aqui.`,
            'em_analise': `🔍 Olá ${nome}!\n\nSua documentação está em revisão detalhada pela nossa equipe. Estamos conferindo cada informação com cuidado pra que seu processo siga sem imprevistos.\n\n📌 Assim que a análise terminar, você receberá uma nova atualização por aqui.\n\n✨ Obrigado pela paciência — estamos cuidando de cada detalhe!`,
            'analise_correcoes': `📝 Olá ${nome}! Analisando o formulario, surgiram algumas dúvidas.\n\n📌 Em breve entraremos em contato!`,
            'processo_aberto': `🎯 Olá ${nome}!\n\nFormulário aprovado! ✅ Agora vamos iniciar o processo junto ao consulado.\n\n📌 Próximo passo: você vai receber o boleto da *taxa consular (MRV)* para pagamento.\n\n✨ Qualquer dúvida, é só chamar!`,
            'boleto_emitido': `💰 Olá ${nome}!\n\nO boleto/pix da *taxa consular (MRV)* foi emitido e enviado pra você. 📧\n\n📌 Efetue o pagamento e nos avise, por favor, quando concluir.\n\n✨ Assim que confirmarmos, seguimos com o agendamento!`,
            'boleto_pago': `✅ Olá ${nome}! Confirmamos o pagamento da taxa consular!\n\n📌 Agora vamos prosseguir com o agendamento da sua entrevista.`,
            'agendado_casv': `✅ Olá ${nome}!\n\nSeu CASV (coleta biométrica) foi agendado! 📅\n\n📌 Verifique os detalhes completos no documento que enviamos.\n\n⚠️ *Leve:* passaporte original + confirmação do agendamento impressa + *CONFIRMATION IMPRESSA*. Chegue com 30 min de antecedência!`,
            'agendado_entrevista': `✅ Olá ${nome}!\n\nSua entrevista no consulado foi agendada! 🎤\n\n📌 Confira data, hora e endereço documento que enviamos.\n\n⚠️ *Leve:* passaporte + confirmação do agendamento impressa. Chegue com 30 min de antecedência!`,
            'treinamento_agendado': `🎯 Olá ${nome}! Seu treinamento foi agendado!\n\n📅 Data e horário enviados por e-mail.\n\n📌 Prepare-se! Estamos com você!`,
            'treinamento_realizado': `✅ Olá ${nome}! Seu treinamento para a entrevista foi concluído!\n\n🎯 Você está preparado(a) para a entrevista!\n\n📌 Lembre-se:\n• Confiança é a chave\n• Responda com clareza\n• Seja objetivo(a)`,
            'entrevista_realizada': `🎤 Olá ${nome}! Sua entrevista foi realizada!\n\n⏳ Agora é aguardar a decisão consular.\n\n📌 O prazo médio é de 7 a 10 dias úteis.\n\n🌟 Fique tranquilo(a)! Em breve teremos novidades.`,
            'visto_aprovado': `🎉🎉 *PARABÉNS, ${nome}!* 🎉🎉\n\nSeu visto americano foi *APROVADO*! 🛂✨\n\n📌 Agora é só aguardar: seu passaporte com o visto será liberado em 7 a 10 dias úteis e avisaremos assim que estiver liberado.\n\n🌟 Foi uma honra fazer parte dessa conquista. Boa viagem! 🇺🇸\n\n━━━━━━━━━━━━━━━━━━━━\n⭐ *Sua avaliação é muito importante!*\n\nSua avaliação dos nossos serviços nos ajuda a melhorar cada vez mais. Desde já, muito obrigado! 🙏\n\n👉 Avalie no Google: https://g.page/r/CZE0ve_rWpbqEBM/review`,
            'passaporte_retornado': `📦 Olá ${nome}!\n\nSeu passaporte com o visto já está disponível para retirada/entrega!\n\n✅ Processo concluído com sucesso!\n\n✈️ Agora é realizar seus sonhos!\n\n🌟 Agradecemos por confiar na GetVisa Assessoria!\n\n━━━━━━━━━━━━━━━━━━━━\n⭐ *Sua avaliação é muito importante!*\n\nSua avaliação dos nossos serviços nos ajuda a melhorar cada vez mais. Desde já, muito obrigado! 🙏\n\n👉 Avalie no Google: https://g.page/r/CZE0ve_rWpbqEBM/review`
        };
        
        const mensagem = mensagens[status] || `🔄 Seu status foi atualizado para: ${status}`;
        const mensagemComLink = mensagem + rodapePortal();
        
        await enviarWhatsApp(telefone, mensagemComLink);
        console.log(`📱 Notificação de status enviada para ${telefone}: ${status}`);
    } catch (error) {
        console.error('❌ Erro ao enviar notificação de status:', error);
    }
}

async function atualizarEtapa(telefone, novaEtapa, dadosAdicionais = {}) {
    try {
        const updateData = {
            etapa_atual: novaEtapa,
            [`data_${novaEtapa}`]: new Date().toISOString(),
            data_atualizacao: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...dadosAdicionais
        };
        const { data, error } = await supabase
            .from('etapas_processo')
            .upsert({ cliente_telefone: telefone, ...updateData }, { onConflict: 'cliente_telefone' })
            .select()
            .single();
        if (error) {
            console.error(`❌ Erro ao atualizar etapa ${novaEtapa}:`, error);
            return { success: false, error };
        }
        console.log(`✅ Etapa ${novaEtapa} atualizada para ${telefone}`);
        await enviarNotificacaoEtapa(telefone, novaEtapa, data);
        return { success: true, data };
    } catch (error) {
        console.error('❌ Erro ao atualizar etapa:', error);
        return { success: false, error };
    }
}

async function enviarNotificacaoEtapa(telefone, etapa, dadosCliente) {
    const mensagens = {
        'formulario_enviado': (nome) => `✅ Olá ${nome}!\n\nRecebemos seu formulário DS-160 com sucesso! 🎉\n\n🔍 Nossa equipe já iniciou a revisão dos dados pra garantir que esteja tudo certo antes de seguir pra próxima etapa.\n\n📌 Se identificarmos qualquer ponto que precise da sua ajuda, entraremos em contato por aqui.`,
        'analise_correcoes': (nome) => `🔍 Olá ${nome}! Estamos analisando seus documentos.\n\n📌 Em breve entraremos em contato se houver correções.`,
        'abertura_processo': (nome) => `🎯 Olá ${nome}!\n\nFormulário aprovado! ✅ Agora vamos iniciar o processo junto ao consulado.\n\n📌 Próximo passo: você vai receber o boleto da *taxa consular (MRV)* para pagamento.\n\n✨ Qualquer dúvida, é só chamar!`,
        'boleto_emitido': (nome) => `💰 Olá ${nome}!\n\nO boleto/pix da *taxa consular (MRV)* foi emitido e enviado pra você. 📧\n\n📌 Efetue o pagamento e nos avise, por favor, quando concluir.\n\n✨ Assim que confirmarmos, seguimos com o agendamento!`,
        'boleto_pago': (nome) => `✅ Olá ${nome}! Pagamento confirmado!\n\n📌 Agora vamos agendar sua coleta biométrica.`,
        'agendado_casv': (nome) => `✅ Olá ${nome}!\n\nSeu CASV (coleta biométrica) foi agendado! 📅\n\n⚠️ *Leve:* passaporte original + confirmação do agendamento + *CONFIRMATION IMPRESSA*. Chegue com 30 min de antecedência!`,
        'treinamento_agendado': (nome) => `🎯 Olá ${nome}! Seu treinamento foi agendado!\n\n📅 Data e horário enviados por e-mail.\n\n📌 Prepare-se! Estamos com você!`,
        'treinamento_realizado': (nome) => `✅ Olá ${nome}! Treinamento concluído!\n\n🎯 Você está preparado(a) para a entrevista!\n\n💪 Confie no seu potencial!`,
        'agendado_entrevista': (nome) => `✅ Olá ${nome}!\n\nSua entrevista no consulado foi agendada! 🎤\n\n📌 Confira data, hora e endereço no documento que enviamos.\n\n⚠️ *Leve:* passaporte + documento de confirmação impressa. Chegue com 30 min de antecedência!`,
        'entrevista_realizada': (nome) => `🎤 Olá ${nome}! Entrevista realizada!\n\n⏳ Agora é aguardar a decisão consular.\n\n📌 Prazo médio: 7 a 10 dias úteis.`,
        'visto_aprovado': (nome) => `🎉🎉 *PARABÉNS, ${nome}!* 🎉🎉\n\nSeu visto americano foi *APROVADO*! 🛂✨\n\n📌 Agora é só aguardar: seu passaporte com o visto será liberado em 7 a 10 dias úteis e avisaremos assim que estiver liberado.\n\n🌟 Foi uma honra fazer parte dessa conquista. Boa viagem! 🇺🇸\n\n━━━━━━━━━━━━━━━━━━━━\n⭐ *Sua avaliação é muito importante!*\n\nSua avaliação dos nossos serviços nos ajuda a melhorar cada vez mais. Desde já, muito obrigado! 🙏\n\n👉 Avalie no Google: https://g.page/r/CZE0ve_rWpbqEBM/review`,
        'visto_recusado': (nome) => `😔 Olá ${nome},\n\nConforme conversamos, seu visto não foi aprovado desta vez.\n\n📌 Reforço: isso *não é o fim*. A recusa é mais comum do que parece, e com a estratégia certa muitos conseguem reverter.\n\n💬 Se surgir qualquer dúvida ou quiser conversar mais sobre os próximos passos, é só chamar:\n👉 [Fale com um especialista](https://wa.me/5521974601812)\n\n💪 Estamos juntos nessa. Isso não muda o seu objetivo!`,
        'passaporte_retornado': (nome) => `📦 Olá ${nome}!\n\nSeu passaporte com o visto está disponível!\n\n✅ Processo concluído com sucesso!\n\n🌟 Agradecemos por confiar na GetVisa!\n\n━━━━━━━━━━━━━━━━━━━━\n⭐ *Sua avaliação é muito importante!*\n\nSua avaliação dos nossos serviços nos ajuda a melhorar cada vez mais. Desde já, muito obrigado! 🙏\n\n👉 Avalie no Google: https://g.page/r/CZE0ve_rWpbqEBM/review`,
        'finalizado': (nome) => `🏁 Olá ${nome}!\n\nSeu processo foi finalizado com sucesso!\n\n🌟 Agradecemos por confiar na GetVisa Assessoria!`
    };
        const nome = dadosCliente?.nome || 'Cliente';
    const mensagem = mensagens[etapa]?.(nome) || `🔄 Seu processo foi atualizado para: ${ETAPAS[etapa]?.label || etapa}`;
    const mensagemComLink = mensagem + rodapePortal();
    try {
        await enviarWhatsApp(telefone, mensagemComLink);
        console.log(`📱 Notificação de etapa enviada para ${telefone}: ${etapa}`);
    } catch (error) {
        console.error('❌ Erro ao enviar notificação:', error);
    }
}

async function buscarClienteEmQualquerTabela(telefoneLimpo) {
    const tabelas = ['clientes', 'clientes_ativos', 'clientes_finalizados', 'contatos_amigos'];
    for (const tabela of tabelas) {
        try {
            const { data, error } = await supabase.from(tabela).select('*').eq('telefone', telefoneLimpo).maybeSingle();
            if (!error && data) return data;
        } catch (e) {}
    }
    return null;
}

async function criarEtapaInicial(telefone) {
    try {
        const { data, error } = await supabase
            .from('etapas_processo')
            .insert({
                cliente_telefone: telefone,
                etapa_atual: 'formulario_enviado',
                data_atualizacao: new Date().toISOString(),
                historico: [{ etapa: 'formulario_enviado', data: new Date().toISOString(), observacao: 'Formulário DS-160 recebido' }],
                data_formulario_enviado: new Date().toISOString()
            })
            .select()
            .single();
        if (error) throw error;
        console.log('✅ Etapa inicial criada para:', telefone);
        return data;
    } catch (error) {
        if (error.code === '23505') {
            console.log('⚠️ Etapa inicial já existe para este cliente:', telefone);
            return null;
        }
        console.error('❌ Erro ao criar etapa inicial:', error);
        throw error;
    }
}

// ============================================================
// 8. FUNÇÕES DE DETECÇÃO DE INTENÇÃO E RESPOSTAS DO BOT
// ============================================================
function normalizarTexto(texto) {
    return String(texto || '').toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
        .replace(/[!?.,;:()[\]$|{}]/g,' ')
        .replace(/\s+/g,' ').trim();
}

function detectarIntencao(mensagem) {
    const texto = normalizarTexto(mensagem);
    if (!texto) return 'desconhecida';

    const saudacoes = ['oi','ola','bom dia','boa tarde','boa noite','opa','e ai','tudo bem','hello','hi'];
    if (saudacoes.some(item => texto === item || texto.startsWith(item + ' '))) return 'saudacao';

    if (['ds160','formulario ds160','quero preencher ds160','preciso do ds160',
         'formulario visto americano','preencher visto americano','quero o formulario','link do formulario'].some(item => texto.includes(item)))
        return 'solicitar_ds160';

    if (['status','andamento','situacao','etapa','fase','progresso',
         'como esta meu processo','como esta o meu processo','qual o andamento','qual a situacao'].some(item => texto.includes(item)))
        return 'andamento';

    if (['documento','documentos','documentacao','requisito','requisitos','papel','papeis'].some(item => texto.includes(item)))
        return 'documentos';

    if (['prazo','quanto tempo','quanto demora','demora','dias','semanas','agendamento','processamento'].some(item => texto.includes(item)))
        return 'prazo';

    if (['pagamento','pagar','preco','valor','valores','quanto custa','custo','investimento','taxa'].some(item => texto.includes(item)))
        return 'pagamento';

    if (['ajuda','atendente','especialista','falar com alguem','contato','humano'].some(item => texto.includes(item)))
        return 'ajuda';

    if (['negado','negativa','recusado','recusaram','deportado','visto negado'].some(item => texto.includes(item)))
        return 'visto_negado';

    if (texto.includes('visto americano') || texto.includes('visto eua') || texto.includes('visto estados unidos') ||
        texto.includes('visto usa') || texto.includes('b1') || texto.includes('b2')) return 'visto_americano';
    if (texto.includes('visto canadense') || texto.includes('visto canada')) return 'visto_canadense';
    if (texto.includes('visto australiano') || texto.includes('visto australia')) return 'visto_australiano';
    if (texto.includes('eta uk') || texto.includes('reino unido') || texto.includes('inglaterra')) return 'eta_uk';
    if (texto.includes('passaporte')) return 'passaporte';

    if (['quero fazer o visto','quero meu visto','iniciar processo','comecar processo',
         'quero contratar','quero iniciar','vou contratar','quero informação','quero saber','me ajuda'].some(item => texto.includes(item)))
        return 'iniciar_processo';

    if (['indicar','recomendar','amigo','conhecido','contato de amigo','posso indicar','quero indicar','indicacao','recomendacao'].some(item => texto.includes(item)))
        return 'indicar_amigo';

    if (['falar com especialista','falar com atendente','falar com humano','quero falar com alguem','preciso de ajuda especializada',
         'duvida nao contemplada','caso especifico','situacao diferente'].some(item => texto.includes(item)))
        return 'falar_especialista';

    if (['duvida','pergunta','esclarecimento','informacao adicional','nao entendi','pode me explicar','gostaria de saber'].some(item => texto.includes(item)))
        return 'duvida_geral';

    if (['otimo','excelente','muito bom','gostei','parabens','feedback','avaliacao'].some(item => texto.includes(item)))
        return 'feedback';

    return 'desconhecida';
}

function getMensagemFormularioParaBot(nomeCliente) {
    let primeiroNome = obterNomeExibicao(nomeCliente);
    return `🌟 *ÓTIMO, ${primeiroNome.toUpperCase()}!* 🌟\n\n` +
           `Para iniciarmos seu processo, preciso que você preencha nosso formulário com os dados do visto americano.\n\n` +
           `📋 *LINK DO FORMULÁRIO:*\n` +
           `🔗 [Clique aqui para preencher o formulário](https://app.getvisa.com.br/formulario-ds160)` +
           `⏱️ *Tempo estimado:* 15-20 minutos\n` +
           `📱 *Pode preencher pelo celular ou computador*\n\n` +
           `✅ *Depois de preencher:*\n` +
           `• Nossa equipe fará a análise dos dados\n` +
           `• Você receberá a confirmação no celular\n` +
           `• Iniciaremos o agendamento da entrevista\n\n` +
           `💡 *Dica:* Tenha seu passaporte em mãos para preencher os dados corretamente.\n\n` +
           `📱 Dúvidas? Fale com a gente: [Fale com nosso especialista](https://wa.me/5521974601812)\n\n` +
           `⚡ *Vamos realizar seu sonho de viajar para os EUA!* ✈️`;
}

function getMensagemFormularioComEspecialista(nomeCliente) {
    let primeiroNome = obterNomeExibicao(nomeCliente);
    return `🎯 *Perfeito, ${primeiroNome}!* 🎯\n\n` +
           `Seu especialista já está aguardando o formulário para dar início ao seu processo.\n\n` +
           `📋 *Preencha agora mesmo o DS-160:*\n` +
           `🔗 [Clique aqui para preencher o formulário](https://app.getvisa.com.br/formulario-ds160)\n\n` +
           `⏱️ *Em até 20 minutos* você conclui.\n` +
           `📱 Pode preencher pelo celular ou computador.\n\n` +
           `✅ *Quando terminar:*\n` +
           `• Nossa equipe fará a análise dos dados em até 24h\n` +
           `• Você receberá a confirmação no whatsapp\n` +
           `• Iniciaremos o agendamento da entrevista\n\n` +
           `💡 *Dica:* Tenha seu passaporte em mãos.\n\n` +
           `📱 Dúvidas? Chame a gente: [Fale com nosso especialista](https://wa.me/5521974601812)\n\n` +
           `⚡ *Vamos realizar seu sonho!* ✈️`;
}

function gerarRespostaBot(intencao, nome, etapaAtual) {
    const primeiroNome = obterNomeExibicao(nome);
    const respostas = {
        saudacao: `👋 Olá, ${primeiroNome}!\n\nSou o assistente da GetVisa Assessoria. Estou aqui para ajudar com informações sobre vistos, documentos, prazos e andamento do processo.\n\nComo posso ajudar?`,
        solicitar_ds160: getMensagemFormularioParaBot(primeiroNome),
        andamento: `📊 Vou verificar o andamento do seu processo agora mesmo.`,
        documentos: `Para informações sobre documentos, ${primeiroNome}, preciso saber qual visto ou serviço você precisa. Por exemplo, "documentos para visto americano".`,
        prazo: `Os prazos variam bastante, ${primeiroNome}. Para qual visto ou serviço você gostaria de saber o prazo?`,
        pagamento: `Para informações sobre pagamentos, ${primeiroNome}, preciso saber qual serviço ou etapa do processo você se refere. Você pode me dar mais detalhes?`,
        ajuda: `Olá, ${primeiroNome}! Se precisar de ajuda ou quiser falar com um especialista, pode me chamar ou entrar em contato direto pelo WhatsApp: [Fale com nosso especialista](https://wa.me/5521974601812).`,
        visto_negado: `Se o seu visto foi negado, ${primeiroNome}, não se preocupe! Temos um serviço de recuperação. Acesse: <a href="https://getvisa.com.br/visto-americano-negado" target="_blank">getvisa.com.br/visto-americano-negado</a> para uma análise gratuita.`,
        visto_americano: `O Visto Americano (B1/B2) é para turismo e negócios, ${primeiroNome}. O processo envolve preenchimento do DS-160, agendamento de entrevista e coleta de biometria. Saiba mais em <a href="https://getvisa.com.br/visto-americano" target="_blank">getvisa.com.br/visto-americano</a>.`,
        visto_canadense: `Para o Visto Canadense, ${primeiroNome}, o processo geralmente é online e pode incluir biometria. Existem diferentes tipos de visto dependendo do seu objetivo. Mais detalhes em <a href="https://getvisa.com.br/visto-canadense" target="_blank">getvisa.com.br/visto-canadense</a>.`,
        visto_australiano: `O Visto Australiano, ${primeiroNome}, é solicitado online e pode exigir o envio de documentos. É importante verificar os requisitos específicos para o seu tipo de viagem. Informações em <a href="https://getvisa.com.br/visto-australiano" target="_blank">getvisa.com.br/visto-australiano</a>.`,
        eta_uk: `O eTA UK é uma autorização eletrônica de viagem para o Reino Unido, ${primeiroNome}. Você precisará de um passaporte válido e preencher o formulário online. Ele não é um visto, mas uma permissão para entrar. Informações em <a href="https://getvisa.com.br/eta-uk" target="_blank">getvisa.com.br/eta-uk</a>.`,
        passaporte: `O passaporte é o documento de viagem essencial, ${primeiroNome}. Para solicitá-lo ou renová-lo, você deve agendar um atendimento na Polícia Federal. Podemos te auxiliar com as informações necessárias. Visite <a href="https://getvisa.com.br/passaporte" target="_blank">getvisa.com.br/passaporte</a>.`,
        iniciar_processo: `Excelente, ${primeiroNome}! Para iniciar seu processo de visto, por favor, visite nosso site <a href="https://www.getvisa.com.br/iniciar-processo" target="_blank">www.getvisa.com.br/iniciar-processo</a> ou entre em contato com nossa equipe para um atendimento personalizado.`,
        indicar_amigo: `👥 *Olá ${primeiroNome}!*\n\nQue legal você indicar a GetVisa! 🌟\n\n📱 *Compartilhe:* wa.me/5521974601812\n🌐 *Site:* getvisa.com.br\n📋 *Formulário:* https://app.getvisa.com.br/formulario-ds160\n\n🎁 *Bônus para você:*\nIndique um amigo que feche o processo e ganhe 10% de desconto!`,
        falar_especialista: `👨‍💼 *Olá ${primeiroNome}!*\n\nEntendi que você tem uma situação específica.\n\n📱 *Fale com nossa equipe diretamente:*\n[Clique aqui](https://wa.me/5521974601812)\n\n📧 *Ou por e-mail:* contato@getvisa.com.br\n\n⏰ *Atendimento:* Seg-Sex, 9h às 18h\n📌 *Resposta:* até 2 horas`,
        duvida_geral: `🤔 *Olá ${primeiroNome}!*\n\nPosso ajudar com:\n\n1️⃣ *Documentos* - Quais levar\n2️⃣ *Prazo* - Quanto tempo demora\n3️⃣ *Status* - Andamento do seu processo\n4️⃣ *Valores* - Quanto custa\n\n💡 *Seja específico(a)*, ex: "documentos para visto"`,
        feedback: `⭐ *Olá ${primeiroNome}!*\n\nFicamos felizes com seu feedback! 🌟\n\n📱 *Compartilhe sua experiência:*\n[Clique aqui](https://wa.me/5521974601812)\n\n📧 *Ou por e-mail:* contato@getvisa.com.br\n\n⭐ *Avalie-nos:* Excelente | Bom | Regular`
    };
    return respostas[intencao] || `Olá, ${primeiroNome}!\n\nNão consegui identificar sua solicitação.\n\nVocê pode perguntar sobre documentos, prazo, pagamento ou andamento do processo.`;
}

// ============================================================
// 9. FUNÇÕES DE MENU E SUBMENU
// ============================================================
async function getMenuPrincipal() {
    return '🌟 GETVISA - ASSESSORIA EM VISTOS\n\n' +
           'Escolha o serviço desejado:\n\n' +
           '1️⃣ - 🇺🇸 VISTO AMERICANO\n' +
           '2️⃣ - 🇨🇦 VISTO CANADENSE\n' +
           '3️⃣ - 🇦🇺 VISTO AUSTRALIANO\n' +
           '4️⃣ - 🇬🇧 eTA UK (REINO UNIDO)\n' +
           '5️⃣ - 🇨🇦 eTA CANADENSE\n' +
           '6️⃣ - 🛂 PASSAPORTE\n' +
           '7️⃣ - 📞 AJUDA / CONTATO\n\n' +
           'Digite o número da opção (1-7) ou 0 para ver este MENU novamente';
}

function getSubmenu(service) {
    const names = {
        'visto_americano': '🇺🇸 VISTO AMERICANO',
        'visto_canadense': '🇨🇦 VISTO CANADENSE',
        'visto_australiano': '🇦🇺 VISTO AUSTRALIANO',
        'eta_uk': '🇬🇧 eTA UK',
        'eta_canadense': '🇨🇦 eTA CANADENSE',
        'passaporte': '🛂 PASSAPORTE'
    };
    const isPassaporte = service === 'passaporte';
    const opcao5 = isPassaporte ? '🏛️ ONDE FAZER' : '🔄 VISTO NEGADO';
    const nome = names[service] || 'SERVIÇO';
    return '📋 ' + nome + '\n\n' +
        '1️⃣ - 💰 PREÇO\n' +
        '2️⃣ - ⏱️ PRAZO\n' +
        '3️⃣ - 📄 DOCUMENTOS\n' +
        '4️⃣ - 🔄 PROCESSO\n' +
        '5️⃣ - ' + opcao5 + '\n' +
        '6️⃣ - 📊 AVALIAÇÃO GRATUITA\n' +
        '7️⃣ - 👨‍💼 FALAR COM ESPECIALISTA\n\n' +
        '0️⃣ - VOLTAR AO MENU PRINCIPAL\n\n' +
        'Digite o número da opção (1-7)';
}

function getRespostaSubmenu(servico, opcao) {
    const respostas = {
        preco: {
            visto_americano: '💰 INVESTIMENTO - VISTO AMERICANO\n\n💵 Taxa Consular: ~R$ 960,00\n💼 Assessoria GetVisa: R$ 350,00\n\n✅ INCLUI: Preenchimento DS-160, agendamento, preparação para entrevista e acompanhamento total.\n\nDigite 0 para voltar ao MENU principal',
            visto_canadense: '💰 INVESTIMENTO - VISTO CANADENSE\n\n💵 Taxa Consular: ~R$ 750,00\n💼 Assessoria GetVisa: R$ 400,00\n\n✅ INCLUI: Aplicação online, biometria, preparação de documentos e acompanhamento.\n\nDigite 0 para voltar ao MENU principal',
            visto_australiano: '💰 INVESTIMENTO - VISTO AUSTRALIANO\n\n💵 Taxa Consular: ~R$ 850,00\n💼 Assessoria GetVisa: R$ 450,00\n\n✅ INCLUI: Análise de perfil, aplicação online, documentação específica.\n\nDigite 0 para voltar ao MENU principal',
            eta_uk: '💰 INVESTIMENTO - eTA UK\n\n💵 Taxa: ~R$ 120,00\n💼 Assessoria GetVisa: R$ 150,00\n\n✅ INCLUI: Aplicação online, validação de dados, acompanhamento.\n\nDigite 0 para voltar ao MENU principal',
            eta_canadense: '💰 INVESTIMENTO - eTA CANADENSE\n\n💵 Taxa: ~R$ 50,00\n💼 Assessoria GetVisa: R$ 100,00\n\n✅ INCLUI: Aplicação online rápida, validação, entrega por e-mail.\n\nDigite 0 para voltar ao MENU principal',
            passaporte: '💰 INVESTIMENTO - PASSAPORTE\n\n💵 Taxa PF: ~R$ 257,00\n💼 Assessoria GetVisa: R$ 150,00\n\n✅ INCLUI: Agendamento, orientação documental, acompanhamento.\n\nDigite 0 para voltar ao MENU principal'
        },
        prazo: {
            visto_americano: '⏱️ PRAZO - VISTO AMERICANO\n\nAgendamento da entrevista: Depende do consulado escolhido\nRetorno do passaporte com visto: 7 a 10 dias úteis, após entrevista\n\nDigite 0 para voltar ao MENU principal',
            visto_canadense: '⏱️ PRAZO - VISTO CANADENSE\n\nProcessamento: 4 a 8 semanas\nRetorno: 2 a 3 dias úteis\n\nTotal estimado: 30 a 60 dias\n\nDigite 0 para voltar ao MENU principal',
            visto_australiano: '⏱️ PRAZO - VISTO AUSTRALIANO\n\nProcessamento: 2 a 4 semanas\n\nTotal estimado: 15 a 30 dias\n\nDigite 0 para voltar ao MENU principal',
            eta_uk: '⏱️ PRAZO - eTA UK\n\nProcessamento: até 72 horas\n\nTotal estimado: 1 a 3 dias\n\nDigite 0 para voltar ao MENU principal',
            eta_canadense: '⏱️ PRAZO - eTA CANADENSE\n\nProcessamento: até 24 horas\n\nTotal estimado: 1 dia\n\nDigite 0 para voltar ao MENU principal',
            passaporte: '⏱️ PRAZO - PASSAPORTE\n\nEmissão: 7 a 15 dias úteis\n\nTotal estimado: 10 a 20 dias\n\nDigite 0 para voltar ao MENU principal'
        },
        documentos: {
            visto_americano: '📄 DOCUMENTOS - VISTO AMERICANO\n\nOBRIGATÓRIOS:\n- Passaporte válido (mínimo 6 meses)\n- Foto 5x7 recente\n- Comprovante da taxa consular\n- DS-160 preenchido\n\nRECOMENDADOS:\n- Comprovante de renda\n- Extratos bancários\n- Comprovante de imóvel/veículo\n\nDigite 0 para voltar ao MENU principal',
            visto_canadense: '📄 DOCUMENTOS - VISTO CANADENSE\n\nOBRIGATÓRIOS:\n- Passaporte válido\n- Foto digital\n- Comprovantes financeiros\n\nRECOMENDADOS:\n- Carta de intenção\n- Histórico de viagens\n- Vínculos com o Brasil\n\nDigite 0 para voltar ao MENU principal',
            visto_australiano: '📄 DOCUMENTOS - VISTO AUSTRALIANO\n\nOBRIGATÓRIOS:\n- Passaporte válido\n- Comprovantes de recursos\n- Seguro saúde (recomendado)\n\nRECOMENDADOS:\n- Roteiro de viagem\n- Reservas de hospedagem\n\nDigite 0 para voltar ao MENU principal',
            eta_uk: '📄 DOCUMENTOS - eTA UK\n\nOBRIGATÓRIOS:\n- Passaporte válido\n- E-mail válido\n- Dados de viagem\n\nPROCESSO:\n- Aplicação 100% online\n\nDigite 0 para voltar ao MENU principal',
            eta_canadense: '📄 DOCUMENTOS - eTA CANADENSE\n\nOBRIGATÓRIOS:\n- Passaporte válido\n- Cartão de crédito para taxa\n- E-mail válido\n\nPROCESSO:\n- Aplicação 100% online\n\nDigite 0 para voltar ao MENU principal',
            passaporte: '📄 DOCUMENTOS - PASSAPORTE\n\nOBRIGATÓRIOS:\n- RG original\n- CPF\n- Título de eleitor (homens 18-70)\n- Certidão de nascimento/casamento\n- Comprovante de quitação militar (homens)\n\nDigite 0 para voltar ao MENU principal'
        },
        processo: {
            visto_americano: '🔄 PROCESSO - VISTO AMERICANO\n\n- Análise de perfil\n- Preenchimento do DS-160\n- Pagamento da taxa consular\n- Agendamento da entrevista\n- Coleta biométrica (CASV)\n- Entrevista no Consulado\n- Retirada do passaporte\n\nDigite 0 para voltar ao MENU principal',
            visto_canadense: '🔄 PROCESSO - VISTO CANADENSE\n\n- Análise de perfil\n- Aplicação online GCKey\n- Pagamento das taxas\n- Agendamento da biometria\n- Coleta de dados biométricos\n- Entrevista (se solicitado)\n- Decisão e envio\n\nDigite 0 para voltar ao MENU principal',
            visto_australiano: '🔄 PROCESSO - VISTO AUSTRALIANO\n\n- Análise de perfil\n- Aplicação online ImmiAccount\n- Pagamento das taxas\n- Envio de documentos\n- Acompanhamento\n- Decisão por e-mail\n\nDigite 0 para voltar ao MENU principal',
            eta_uk: '🔄 PROCESSO - eTA UK\n\n- Coleta de dados\n- Aplicação online\n- Pagamento da taxa\n- Análise automatizada\n- Recebimento por e-mail\n- Vincular ao passaporte\n\nDigite 0 para voltar ao MENU principal',
            eta_canadense: '🔄 PROCESSO - eTA CANADENSE\n\n- Coleta de dados\n- Aplicação online\n- Pagamento da taxa\n- Análise automatizada\n- Recebimento por e-mail\n- Vincular ao passaporte\n\nDigite 0 para voltar ao MENU principal',
            passaporte: '🔄 PROCESSO - PASSAPORTE\n\n- Agendamento no site da PF\n- Separação dos documentos\n- Pagamento da GRU\n- Comparecimento ao posto\n- Coleta de dados biométricos\n- Aguardar emissão\n- Retirada do passaporte\n\nDigite 0 para voltar ao MENU principal'
        }
    };
    const resposta = respostas[opcao] && respostas[opcao][servico];
    return resposta || `📋 INFORMAÇÕES EM BREVE\n\nEstamos preparando o conteúdo específico para ${servico.replace('_',' ').toUpperCase()}.\n\nDigite 0 para voltar ao MENU principal`;
}

// ============================================================
// 10. FUNÇÕES DE PROCESSAMENTO DAS MENSAGENS (FLUXO PRINCIPAL)
// ============================================================

async function gerenciarTriagem(phone, message, state) {
    console.log(`📌 Triagem - Estado atual: ${state.step}, telefone: ${phone}`);
    state.lastActivity = Date.now();

    const msgLower = message.trim().toLowerCase();

    // Comando 0: reinicia a triagem (exceto se já estiver no início)
    if (msgLower === '0' && state.step !== TRIAGEM_STEPS.PERGUNTAR_TIPO) {
        state.step = TRIAGEM_STEPS.PERGUNTAR_TIPO;
        state.tipo = null;
        state.nome = null;
        state.email = null;
        userState.set(phone, state);
        await enviarWhatsApp(phone, `👋 Vamos recomeçar. Digite 1, 2 ou 3.`);
        return;
    }

    // Função para fallback (especialista) – usada apenas na escolha inicial
    async function encaminharParaEspecialista() {
        const mensagem = `🤔 *Sua demanda será analisada e em breve um especialista entrará em contato.*

📧 Caso prefira, envie um e-mail para contato@getvisa.com.br

Digite *0* para recomeçar.`;
        await enviarWhatsApp(phone, mensagem);
        state.step = TRIAGEM_STEPS.PERGUNTAR_TIPO;
        state.tipo = null;
        state.nome = null;
        state.email = null;
        userState.set(phone, state);
    }

    // Função para resetar para a mensagem de boas-vindas (usada quando entrada inválida)
    // Função para resetar para a mensagem de boas-vindas
    async function resetarParaBoasVindas() {
        state.step = TRIAGEM_STEPS.PERGUNTAR_TIPO;
        state.tipo = null;
        state.nome = null;
        state.email = null;
        userState.set(phone, state);
        
        const msg = `👋 Olá! Seja bem-vindo(a) à **GetVisa Assessoria**! 🇺🇸

Somos especialistas em vistos americanos e viagens internacionais!

Para eu saber como posso te ajudar melhor, me diga:

1️⃣ - Sou Cliente (já estou em processo de visto)
2️⃣ - Informações sobre Vistos, eTA, ESTA, Passaporte
3️⃣ - Outros assuntos (contato pessoal, fornecedor, etc)

👉 *Responda com o número da opção desejada.*`;
        await enviarWhatsApp(phone, msg);
    }

    switch (state.step) {
        case TRIAGEM_STEPS.PERGUNTAR_TIPO: {
            const msg = `👋 Olá! Seja bem-vindo(a) à **GetVisa Assessoria**! 🇺🇸

Somos especialistas em vistos americanos e viagens internacionais!

Para eu saber como posso te ajudar melhor, me diga:

1️⃣ - Sou Cliente (já estou em processo de visto)
2️⃣ - Informações sobre Vistos, eTA, ESTA, Passaporte
3️⃣ - Outros assuntos (contato pessoal, fornecedor, etc)

👉 *Responda com o número da opção desejada.*`;
            await enviarWhatsApp(phone, msg);
            state.step = TRIAGEM_STEPS.AGUARDANDO_RESPOSTA;
            userState.set(phone, state);
            break;
        }

        case TRIAGEM_STEPS.AGUARDANDO_RESPOSTA: {
            let opcao = message.trim().toLowerCase();

            // 🆕 INTELIGÊNCIA DE TEXTO: Se a pessoa digitar palavras-chave, assume Opção 3
            if (
                opcao.includes('fornecedor') || 
                opcao.includes('contato pessoal') || 
                opcao.includes('pessoal') || 
                opcao.includes('outros') || 
                opcao.includes('não sou cliente') || 
                opcao.includes('nao sou cliente') ||
                opcao.includes('não sou') ||
                opcao.includes('nao sou')
            ) {
                opcao = '3';
            }

            if (!['1','2','3'].includes(opcao)) {
                await encaminharParaEspecialista();
                return;
            }

            if (opcao === '3') {
                console.log(`🔇 Opção 3 detectada para ${phone}, salvando como contato_pessoal...`);

                // 🆕 Última mensagem do bot para este número
                try {
                    await enviarWhatsApp(phone,
                        `Tudo bem! 😊\n\ndeixe sua mensagem, em breve retornarei.\n\nObrigado pelo contato! 🙌`
                    );
                    console.log(`📤 Mensagem de despedida enviada para ${phone}`);
                } catch (e) {
                    console.error('❌ Erro ao enviar despedida:', e);
                }

                const { data, error } = await supabase.from('clientes').upsert({
                    telefone: phone,
                    nome: 'Contato Pessoal',
                    tipo_contato: 'contato_pessoal',
                    status: 'formulario_enviado', // Status válido no ENUM
                    silenciar_bot: true,          // Força o silenciamento
                    data_contato: new Date().toISOString(),
                    onboarding_completo: true
                }, { onConflict: 'telefone' });
                
                if (error) {
                    console.error(`❌ Erro ao salvar contato pessoal:`, error);
                } else {
                    console.log(`✅ Contato pessoal salvo:`, data);
                }
                userState.delete(phone);
                console.log(`🔇 Contato pessoal ${phone} silenciado (próximas mensagens não serão respondidas).`);
                return;
            }
            
            if (opcao === '1') {
                state.tipo = 'cliente';
                state.step = TRIAGEM_STEPS.AGUARDANDO_EMAIL_CLIENTE;
                userState.set(phone, state);
                await enviarWhatsApp(phone, `✅ Entendi! Você já está em processo de visto.\n\nPara verificar o andamento do seu processo, me informe:\n\n📧 **Qual é o seu e-mail cadastrado?**\n\nEx: maria@email.com`);
                return;
            }
            
            if (opcao === '2') {
                state.tipo = 'lead';
                state.step = TRIAGEM_STEPS.AGUARDANDO_NOME_LEAD;
                userState.set(phone, state);
                await enviarWhatsApp(phone, `📋 Ótimo! Vou te ajudar com todas as informações sobre vistos e viagens!\n\n📌 *Para começar, me diga seu nome completo:*\n\nEx: Maria Silva`);
                return;
            }
            break;
        }

        case TRIAGEM_STEPS.AGUARDANDO_EMAIL_CLIENTE: {
            if (msgLower === '2') {
                state.tipo = 'lead';
                state.step = TRIAGEM_STEPS.AGUARDANDO_NOME_LEAD;
                userState.set(phone, state);
                await enviarWhatsApp(phone, `📋 Ótimo! Vou te ajudar com todas as informações sobre vistos e viagens!\n\n📌 *Para começar, me diga seu nome completo:*\n\nEx: Maria Silva`);
                return;
            }
            const email = message.trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                await resetarParaBoasVindas();
                return;
            }
            const { data: cliente, error } = await supabase
                .from('clientes')
                .select('*')
                .eq('email', email)
                .maybeSingle();
            if (error || !cliente) {
                await enviarWhatsApp(phone, `❌ Nenhum cliente encontrado com este e-mail.\n\n📌 Verifique se o e-mail está correto ou cadastre-se como lead digitando *2*.`);
                return;
            }
            await supabase
                .from('clientes')
                .update({ telefone: phone, tipo_contato: 'cliente', updated_at: new Date().toISOString() })
                .eq('email', email);
            userState.delete(phone);
            await processarClienteExistente(phone, '', cliente);
            break;
        }

        case TRIAGEM_STEPS.AGUARDANDO_NOME_LEAD: {
            if (msgLower === '0') {
                state.step = TRIAGEM_STEPS.PERGUNTAR_TIPO;
                state.tipo = null;
                state.nome = null;
                state.email = null;
                userState.set(phone, state);
                await enviarWhatsApp(phone, `👋 Vamos recomeçar. Digite 1, 2 ou 3.`);
                return;
            }
            const nome = message.trim();
            if (nome.length < 3) {
                await resetarParaBoasVindas();
                return;
            }
            state.nome = nome;
            state.step = TRIAGEM_STEPS.AGUARDANDO_EMAIL_LEAD;
            userState.set(phone, state);
            await enviarWhatsApp(phone, `😊 Prazer, ${nome}! Agora me diga:\n\n📧 **Qual é o seu e-mail?**\n\nEx: maria@email.com`);
            break;
        }

        case TRIAGEM_STEPS.AGUARDANDO_EMAIL_LEAD: {
            if (msgLower === '0') {
                state.step = TRIAGEM_STEPS.PERGUNTAR_TIPO;
                state.tipo = null;
                state.nome = null;
                state.email = null;
                userState.set(phone, state);
                await enviarWhatsApp(phone, `👋 Vamos recomeçar. Digite 1, 2 ou 3.`);
                return;
            }
            const email = message.trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                await resetarParaBoasVindas();
                return;
            }
            // Salvar lead
            await supabase
                .from('clientes')
                .upsert({
                    telefone: phone,
                    nome: state.nome,
                    email: email,
                    tipo_contato: 'lead',
                    status: 'lead',
                    data_contato: new Date().toISOString(),
                    onboarding_completo: true
                }, { onConflict: 'telefone' });
            userState.delete(phone);
            const menu = await getMenuPrincipal();
            await enviarWhatsApp(phone, menu);
            break;
        }

        default:
            console.warn(`⚠️ Estado de triagem desconhecido: ${state.step}, reiniciando.`);
            state.step = TRIAGEM_STEPS.PERGUNTAR_TIPO;
            userState.set(phone, state);
            await gerenciarTriagem(phone, message, state);
    }
}

async function processarClienteExistente(phone, message, cliente) {
    const primeiroNome = obterNomeExibicao(cliente.nome);
    const msg = message.trim().toLowerCase();

    // 🆕 REGRA: cliente que já enviou DS-160 recebe apenas resposta acolhedora
    // (as dúvidas principais já foram sanadas no processo de rascunho)
    const jaEnviouDs160 = !['lead', 'formulario_solicitado'].includes(cliente.status);

    if (jaEnviouDs160) {
        // Busca fase atual em etapas_processo (fonte da verdade)
        let etapaAtual = cliente.status || 'formulario_enviado';
        try {
            const { data: etapa } = await supabase
                .from('etapas_processo')
                .select('etapa_atual')
                .eq('cliente_telefone', phone)
                .maybeSingle();
            if (etapa?.etapa_atual) etapaAtual = etapa.etapa_atual;
        } catch (e) {
            console.error('Erro ao buscar etapa em processarClienteExistente:', e);
        }

        const faseLabels = {
            'formulario_enviado': '📋 Formulário recebido - em análise',
            'formulario_recebido': '📋 Formulário recebido - em análise',
            'em_analise': '🔍 Em análise pela equipe',
            'analise_correcoes': '📝 Análise e Correções',
            'processo_aberto': '📌 Processo Aberto',
            'abertura_processo': '📌 Processo Aberto',
            'boleto_emitido': '💰 Boleto Emitido',
            'boleto_pago': '✅ Boleto Pago',
            'agendado_casv': '📅 CASV Agendado',
            'agendamento_realizado': '📅 Agendamento Realizado',
            'agendado_entrevista': '🎤 Entrevista Agendada',
            'treinamento_agendado': '🎯 Treinamento Agendado',
            'treinamento_realizado': '✅ Treinamento Realizado',
            'entrevista_realizada': '🎤 Entrevista Realizada - aguardando decisão',
            'visto_aprovado': '🎉 Visto Aprovado',
            'visto_recusado': '😔 Visto Recusado',
            'passaporte_retornado': '📦 Passaporte Disponível para Retirada'
        };
        const faseLabel = faseLabels[etapaAtual] || '📋 Em andamento';

        await enviarWhatsApp(phone,
            `Olá ${primeiroNome}! 😊\n\n` +
            `📊 *Seu processo está em:* ${faseLabel}\n\n` +
            `Se tiver alguma dúvida, envie sua mensagem e responderemos brevemente. 💬\n\n` +
            `Se preferir falar direto com um especialista:\n` +
            `👉 [Fale com nosso especialista](https://wa.me/5521974601812)\n\n` +
            `Obrigado! 🙌`
        );
        return;
    }

    // ============================================================
    // FLUXO ANTES DO ENVIO DO DS-160 (mantém menus originais)
    // ============================================================
    if (msg === 'menu' || msg === '0') {
        const menu = `📊 *Olá ${primeiroNome}!*\n\nSeu processo está em andamento.\n\nO que você gostaria de fazer?\n\n1️⃣ - Ver status do seu processo\n2️⃣ - Falar com um especialista\n\n0️⃣ - Voltar ao menu principal\n\nDigite o número da opção (1-2)`;
        await enviarWhatsApp(phone, menu);
        return;
    }
    if (msg === '1' || msg.includes('status') || msg.includes('andamento')) {
        await mostrarStatusProcesso(phone, cliente);
        return;
    }
    if (msg === '2' || msg.includes('especialista') || msg.includes('ajuda') || msg.includes('contato')) {
        await enviarWhatsApp(phone, `👨‍💼 *Olá ${primeiroNome}!*\n\n📱 Fale com nossa equipe: wa.me/5521974601812\n📧 contato@getvisa.com.br\n⏰ Seg-Sex, 9h-18h\n\n💡 *Dica:* Tenha seu protocolo DS-160 em mãos.\n\n0️⃣ - Voltar ao menu principal`);
        return;
    }
    await mostrarStatusProcesso(phone, cliente);
}

async function mostrarStatusProcesso(phone, cliente) {
    const primeiroNome = obterNomeExibicao(cliente.nome);
    let etapaAtual = cliente.etapa_atual || cliente.status || 'lead';
    
    const statusLabels = {
        'lead': '📋 Cadastro iniciado - aguardando formulário',
        'formulario_solicitado': '📋 Formulário DS-160 enviado para você',
        'formulario_enviado': '📋 Formulário recebido - em análise',
        'em_analise': '🔍 Em análise pela equipe',
        'analise_correcoes': '📝 Aguardando correções no formulário',
        'processo_aberto': '📌 Processo aberto - aguardando agendamento',
        'boleto_emitido': '💰 Boleto emitido - aguardando pagamento',
        'boleto_pago': '✅ Boleto pago - aguardando agendamento',
        'agendado_casv': '📅 CASV agendado',
        'agendado_entrevista': '🎤 Entrevista agendada',
        'treinamento_agendado': '🎯 Treinamento agendado',
        'treinamento_realizado': '✅ Treinamento concluído',
        'entrevista_realizada': '🎤 Entrevista realizada - aguardando decisão',
        'visto_aprovado': '🎉 Visto APROVADO!',
        'visto_recusado': '😔 Visto recusado - vamos analisar juntos',
        'passaporte_retornado': '📦 Passaporte disponível para retirada'
    };
    
    const label = statusLabels[etapaAtual] || etapaAtual;
    const dataAtualizacao = cliente.updated_at || cliente.data_atualizacao || new Date().toISOString();
    const dataFormatada = new Date(dataAtualizacao).toLocaleDateString('pt-BR');
    
    let mensagem = `📊 *Olá ${primeiroNome}!*\n\n📍 *Status do seu processo:* ${label}\n📅 *Última atualização:* ${dataFormatada}`;
    
    // Adiciona detalhes de agendamento se houver
    if (etapaAtual === 'agendado_casv' || etapaAtual === 'agendado_entrevista') {
        const { data: etapaData } = await supabase
            .from('etapas_processo')
            .select('dados_casv, dados_entrevista')
            .eq('cliente_telefone', phone)
            .maybeSingle();
        if (etapaData) {
            if (etapaData.dados_casv?.data) {
                mensagem += `\n\n📅 *CASV:* ${etapaData.dados_casv.data} às ${etapaData.dados_casv.hora || '--:--'}`;
            }
            if (etapaData.dados_entrevista?.data) {
                mensagem += `\n🎤 *Entrevista:* ${etapaData.dados_entrevista.data} às ${etapaData.dados_entrevista.hora || '--:--'}`;
            }
        }
    }
    
    mensagem += `\n\n💪 *Estamos acompanhando seu caso!*\n\n` +
                `📌 *Sua pergunta foi respondida?* 😊\n\n` +
                `Se precisar de ajuda ou quiser falar com um especialista, pode me chamar ou entrar em contato direto pelo WhatsApp:\n` +
                `[Fale com nosso especialista](https://wa.me/5521974601812)\n\n` +
                `Digite *0* para voltar ao menu principal.`;
    
    await enviarWhatsApp(phone, mensagem);
}

async function processarLead(phone, message, cliente) {
    const nomeLead = obterNomeExibicao(cliente.nome);
    const msg = message.trim().toLowerCase();
        // 🆕 Detecta resposta ao follow-up #2
    const textoLimpo = message.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (textoLimpo === 'ajuda' || textoLimpo === 'quero ajuda' || textoLimpo === 'preciso de ajuda') {
        console.log(`🙋 Lead ${phone} pediu AJUDA via follow-up`);
        
        // Notifica equipe
        try {
            await enviarWhatsApp(process.env.ADMIN_PHONE, 
                `🙋 *LEAD PEDIU AJUDA*\n\n👤 ${nomeLead}\n📱 ${phone}\n\nEle respondeu ao follow-up pedindo ajuda pra preencher o DS-160.`
            );
        } catch (e) {}
        
        // Responde o lead
        await enviarWhatsApp(phone,
            `Perfeito, ${nomeLead.split(' ')[0]}! 🤝\n\n` +
            `Vou pedir pra um especialista te chamar em instantes pra te ajudar a preencher.\n\n` +
            `Enquanto isso, se quiser adiantar:\n` +
            `👉 https://app.getvisa.com.br/formulario-ds160\n\n` +
            `Fica tranquilo(a) que vamos te acompanhar! ✨`
        );
        
        // Marca que pediu ajuda
        try {
            await supabase.from('clientes')
                .update({ followup_parar: true, updated_at: new Date().toISOString() })
                .eq('telefone', phone);
        } catch (e) {}
        
        return;
    }
    
    // Verifica se está em submenu
    const state = userState.get(phone);
    if (state && state.nivel === 'submenu' && state.service) {
        await processarOpcaoNoSubmenu(phone, msg, state);
        return;
    }
    
    if (msg === 'menu' || msg === '0') {
        const menu = await getMenuPrincipal();
        await enviarWhatsApp(phone, menu);
        return;
    }
    
    // Mapeamento de serviços 1-7
    const servicoMap = {
        '1': 'visto_americano',
        '2': 'visto_canadense',
        '3': 'visto_australiano',
        '4': 'eta_uk',
        '5': 'eta_canadense',
        '6': 'passaporte',
        '7': 'ajuda_contato'
    };
    
    if (servicoMap[msg]) {
        const serviceKey = servicoMap[msg];
        if (serviceKey === 'ajuda_contato') {
            await enviarWhatsApp(phone, `📞 *Olá ${nomeLead}!* Precisa de ajuda? 👇\n\n👨‍💼 *Fale com nossa equipe:* wa.me/5521974601812\n📧 contato@getvisa.com.br\n🌐 getvisa.com.br\n📋 https://app.getvisa.com.br/formulario-ds160\n\nDigite 0 para o MENU principal`);
            return;
        }
        
        let userStateData = userState.get(phone) || {};
        userStateData.nivel = 'submenu';
        userStateData.service = serviceKey;
        userStateData.nome = cliente.nome;
        userState.set(phone, userStateData);
        
        const submenu = getSubmenu(serviceKey);
        await enviarWhatsApp(phone, submenu);
        return;
    }
    
    // 🔥 DETECÇÃO DE INTENÇÃO: ANDAMENTO
    const intencao = detectarIntencao(message);
    
    if (intencao === 'andamento') {
        // Já temos o cliente (pelo telefone), então mostra o status
        await mostrarStatusProcesso(phone, cliente);
        return;
    }
    
    if (intencao && intencao !== 'desconhecida') {
        const resposta = gerarRespostaBot(intencao, cliente.nome, null);
        await enviarWhatsApp(phone, resposta);
        return;
    }
    
        // 🆕 BLINDAGEM: Se estiver silenciado, o bot fica em silêncio absoluto.
    // Clientes normais AINDA recebem o fallback para saber que um humano vai responder.
    if (cliente && cliente.silenciar_bot === true) {
        console.log(`🤫 Bot ignorou fallback para cliente silenciado: ${phone}`);
        return;
    }

    // FALLBACK (para clientes normais e leads)
    const nomeCliente = obterNomeExibicao(cliente?.nome || 'Cliente');
    const msgFallback = `🤔 *Olá ${nomeCliente}!*

Não entendi muito bem o que você quis dizer com essa mensagem. 😅

Mas fique tranquilo(a)! Vamos analisar sua demanda e um especialista entrará em contato em breve. ⏳

📧 Caso prefira, envie um e-mail para contato@getvisa.com.br

*Digite 0 para ver o menu principal*`;

    await enviarWhatsApp(phone, msgFallback);
}

async function processarOpcaoNoMenuPrincipal(cleanPhone, messageText, state) {
    console.log('=== MENU PRINCIPAL ===');
    console.log('Mensagem recebida: "' + messageText + '"');

    const servicoMap = {
        '1': 'visto_americano', '2': 'visto_canadense', '3': 'visto_australiano',
        '4': 'eta_uk', '5': 'eta_canadense', '6': 'passaporte'
    };

    try {
        if (servicoMap[messageText]) {
            const serviceKey = servicoMap[messageText];
            state.nivel = 'submenu';
            state.service = serviceKey;
            userState.set(cleanPhone, state);
            await enviarWhatsApp(cleanPhone, getSubmenu(serviceKey));
            return;
        }

        if (messageText === '7') {
            let nomeAjuda = state?.nome || 'Cliente';
            try {
                const { data } = await supabase.from('clientes').select('nome').eq('telefone', cleanPhone).maybeSingle();
                if (data?.nome) nomeAjuda = data.nome;
            } catch (e) {}
            const primeiroNomeAjuda = obterNomeExibicao(nomeAjuda);
            await enviarWhatsApp(cleanPhone, `📞 *Olá ${primeiroNomeAjuda}!* Precisa de ajuda? 👇\n\n👨‍💼 *Fale com nossa equipe:* wa.me/5521974601812\n📧 contato@getvisa.com.br\n🌐 getvisa.com.br\n📋 https://app.getvisa.com.br/formulario-ds160\n\nDigite 0 para o MENU principal`);
            return;
        }

        let intent = null;
        try { intent = detectarIntencao(messageText); } catch (e) {}
        console.log('Intenção detectada:', intent);

        let clienteDB = null;
        try {
            const { data } = await supabase
                .from('clientes')
                .select('status, etapa_atual, nome, consulado')
                .eq('telefone', cleanPhone)
                .maybeSingle();
            if (data) clienteDB = data;
        } catch (e) {}

        const nomeCliente = clienteDB?.nome || state?.nome || 'Cliente';
        const primeiroNome = obterNomeExibicao(nomeCliente);
        let servicoCliente = 'visto_americano';
        if (clienteDB?.consulado) servicoCliente = 'visto_americano';
        else if (clienteDB?.status) servicoCliente = 'visto_americano';

        if (intent === 'iniciar_processo' || intent === 'solicitar_ds160') {
            const msg = (state?.nome && state?.email) 
                ? getMensagemFormularioComEspecialista(nomeCliente)
                : getMensagemFormularioParaBot(nomeCliente);
            await enviarWhatsApp(cleanPhone, msg);
            return;
        }

        if (intent === 'andamento') {
    // Já temos o telefone (cleanPhone), busca o cliente novamente para pegar dados atualizados
    const { data: clienteAtualizado, error } = await supabase
        .from('clientes')
        .select('*')
        .eq('telefone', cleanPhone)
        .maybeSingle();
    
    if (error || !clienteAtualizado) {
        await enviarWhatsApp(cleanPhone, '❌ Ainda não encontrei seu cadastro. Digite 0 para o menu principal.');
        return;
    }
    
    await mostrarStatusProcesso(cleanPhone, clienteAtualizado);
    return;
}

        if (intent === 'documentos') {
            const resposta = getRespostaSubmenu(servicoCliente, 'documentos');
            await enviarWhatsApp(cleanPhone, `📋 *Olá ${primeiroNome}!*\n\n${resposta}`);
            return;
        }

        if (intent === 'prazo') {
            const resposta = getRespostaSubmenu(servicoCliente, 'prazo');
            await enviarWhatsApp(cleanPhone, `⏱️ *Olá ${primeiroNome}!*\n\n${resposta}`);
            return;
        }

        if (intent === 'pagamento') {
            const resposta = getRespostaSubmenu(servicoCliente, 'preco');
            await enviarWhatsApp(cleanPhone, `💰 *Olá ${primeiroNome}!*\n\n${resposta}`);
            return;
        }

        if (intent === 'processo') {
            const resposta = getRespostaSubmenu(servicoCliente, 'processo');
            await enviarWhatsApp(cleanPhone, `🔄 *Olá ${primeiroNome}!*\n\n${resposta}`);
            return;
        }

        if (intent === 'indicar_amigo') {
            await enviarWhatsApp(cleanPhone, `👥 *Olá ${primeiroNome}!* Que legal! 🌟\n\n📱 Compartilhe: wa.me/5521974601812\n🌐 getvisa.com.br\n📋 https://app.getvisa.com.br/formulario-ds160\n\n🎁 *Bônus:* Indique um amigo que feche o processo e ganhe 10% de desconto!\n\nDigite 0 para o menu principal`);
            return;
        }

        if (intent === 'falar_especialista') {
            await enviarWhatsApp(cleanPhone, `👨‍💼 *Olá ${primeiroNome}!*\n\n📱 Fale com nossa equipe: wa.me/5521974601812\n📧 contato@getvisa.com.br\n⏰ Seg-Sex, 9h-18h\n💡 *Dica:* Tenha seu número de protocolo em mãos!\n\nDigite 0 para o menu principal`);
            return;
        }

        if (intent === 'duvida_geral') {
            await enviarWhatsApp(cleanPhone, `🤔 *Olá ${primeiroNome}!*\n\nPosso ajudar com:\n1️⃣ *Documentos* - Quais levar\n2️⃣ *Prazo* - Quanto tempo demora\n3️⃣ *Status* - Andamento do seu processo\n4️⃣ *Valores* - Quanto custa\n\n💡 *Seja específico(a)*, ex: "documentos para visto"\n📱 wa.me/5521974601812\n\nDigite 0 para o menu principal`);
            return;
        }

        if (intent === 'feedback') {
            await enviarWhatsApp(cleanPhone, `⭐ *Olá ${primeiroNome}!* Obrigado! 🌟\n\n📱 wa.me/5521974601812\n📧 contato@getvisa.com.br\n⭐ *Avalie:* Excelente | Bom | Regular\n\nDigite 0 para o menu principal`);
            return;
        }

        if (intent === 'visto_americano') {
            state.nivel = 'submenu';
            state.service = 'visto_americano';
            userState.set(cleanPhone, state);
            await enviarWhatsApp(cleanPhone, getSubmenu('visto_americano'));
            return;
        }

        if (intent === 'visto_negado') {
            await enviarWhatsApp(cleanPhone, `🔄 *Olá ${primeiroNome}!*\n\nTeve o visto negado? Não desanime!\n\n🔗 Análise gratuita: https://getvisa.com.br/visto-americano-negado/\n\n✅ *Oferecemos:*\n• Análise do motivo da negativa\n• Correção do formulário\n• Documentação reforçada\n• Preparação para entrevista\n\n💰 Investimento: R$ 380\n\n📱 [Fale com especialista](wa.me/5521974601812)\n\nDigite 0 para o menu principal`);
            return;
        }

        if (intent && intent !== 'desconhecida' && intent !== 'andamento' && intent !== 'documentos' && intent !== 'prazo' && intent !== 'pagamento') {
            let nomeFallback = state?.nome || 'Cliente';
            try {
                const { data } = await supabase.from('clientes').select('nome').eq('telefone', cleanPhone).maybeSingle();
                if (data?.nome) nomeFallback = data.nome;
            } catch (e) {}
            const primeiroNomeFallback = obterNomeExibicao(nomeFallback);
            let resposta = gerarRespostaBot(intent, state?.nome, state?.etapaAtual);
            resposta = resposta.replace(/Cliente/g, primeiroNomeFallback);
            await enviarWhatsApp(cleanPhone, resposta + '\n\nDigite 0 para o menu principal');
            return;
        }

        console.log('⚠️ Nenhuma intenção detectada para:', messageText);
        let nomeFallback2 = state?.nome || 'Cliente';
        try {
            const { data } = await supabase.from('clientes').select('nome').eq('telefone', cleanPhone).maybeSingle();
            if (data?.nome) nomeFallback2 = data.nome;
        } catch (e) {}
        const primeiroNomeFinal = obterNomeExibicao(nomeFallback2);

        // FALLBACK FINAL (sem link do WhatsApp)
        const fallbackMsg = `🤔 *Olá ${primeiroNomeFinal}!*

Não entendi sua pergunta. 😅

Mas não se preocupe! Vamos analisar sua demanda e um especialista entrará em contato em breve.

📋 *Preencha o formulário DS-160:*
[Clique aqui](https://app.getvisa.com.br/formulario-ds160)

📧 *E-mail:* contato@getvisa.com.br

💡 *Dica:* Para respostas rápidas, use palavras-chave como "documentos", "prazo", "status" ou "valores".

Digite *0* para o menu principal.`;

        await enviarWhatsApp(cleanPhone, fallbackMsg);

    } catch (error) {
        console.error('❌ ERRO NO processarOpcaoNoMenuPrincipal:', error);
        console.error('❌ Stack:', error.stack);
        await enviarWhatsApp(cleanPhone, '❌ Desculpe, ocorreu um erro. Digite 0 para tentar novamente.');
    }
}

async function processarOpcaoNoSubmenu(phone, message, state) {
    const service = state.service;
    const nomeCliente = state.nome ? ', ' + state.nome.split(' ')[0] : '';

    console.log('=== SUBMENU ATIVO: ' + service + ' ===');
    console.log('Opção recebida: ' + message);

        // ⭐ VOLTAR AO MENU PRINCIPAL
    if (message === '0' || message === 'menu' || message === 'voltar') {
        console.log('🔙 Voltando ao menu principal');
        state.nivel = 'principal';
        state.service = null;
        userState.set(phone, state);
        const menu = await getMenuPrincipal();
        await enviarWhatsApp(phone, menu);
        return;
    }


    const opcoesSubmenu = {
        '1': 'preco',
        '2': 'prazo', 
        '3': 'documentos',
        '4': 'processo',
        '5': 'especial',
        '6': 'avaliacao',
        '7': 'especialista'
    };

    if (opcoesSubmenu[message]) {
        switch(message) {
            case '1': {
                const resposta = getRespostaSubmenu(service, 'preco');
                await enviarWhatsApp(phone, resposta + '\n\n📌 ' + nomeCliente + ' - Você está em: ' + getServiceName(service).toUpperCase() + '\nDigite outra opção (1-7) ou 0 para menu principal');
                break;
            }
            case '2': {
                const resposta = getRespostaSubmenu(service, 'prazo');
                await enviarWhatsApp(phone, resposta + '\n\n📌 ' + nomeCliente + ' - Você está em: ' + getServiceName(service).toUpperCase() + '\nDigite outra opção (1-7) ou 0 para menu principal');
                break;
            }
            case '3': {
                const resposta = getRespostaSubmenu(service, 'documentos');
                await enviarWhatsApp(phone, resposta + '\n\n📌 ' + nomeCliente + ' - Você está em: ' + getServiceName(service).toUpperCase() + '\nDigite outra opção (1-7) ou 0 para menu principal');
                break;
            }
            case '4': {
                const resposta = getRespostaSubmenu(service, 'processo');
                await enviarWhatsApp(phone, resposta + '\n\n📌 ' + nomeCliente + ' - Você está em: ' + getServiceName(service).toUpperCase() + '\nDigite outra opção (1-7) ou 0 para menu principal');
                break;
            }
            case '5': {
                if (service === 'passaporte') {
                    const msg = '🏛️ **ONDE FAZER O PASSAPORTE**\n\nO passaporte é emitido pela Polícia Federal...\n\n📌 ' + nomeCliente + ' - Você está em: PASSAPORTE\nDigite outra opção (1-7) ou 0 para menu principal';
                    await enviarWhatsApp(phone, msg);
                } else {
                    const msg = '🔄 VISTO NEGADO - RECUPERAÇÃO\n\nTeve o visto negado? Não desanime!\n\n🔗 Análise gratuita: https://getvisa.com.br/visto-americano-negado/\n\n📌 ' + nomeCliente + ' - Você está em: ' + getServiceName(service).toUpperCase() + '\nDigite outra opção (1-7) ou 0 para menu principal';
                    await enviarWhatsApp(phone, msg);
                }
                break;
            }
            case '6': {
                const links = {
                    'visto_americano': 'https://getvisa.com.br/simulador-visto-americano/',
                    'visto_canadense': 'https://getvisa.com.br/simulador-visto-canadense/',
                    'visto_australiano': 'https://getvisa.com.br/simulador-visto-australiano/',
                    'eta_uk': 'https://getvisa.com.br/simulador-eta-uk/',
                    'eta_canadense': 'https://getvisa.com.br/simulador-eta-canadense/',
                    'passaporte': 'https://getvisa.com.br/formulario-passaporte/'
                };
                const link = links[service] || 'https://getvisa.com.br/simulador-visto-americano/';
                const msg = '📋 AVALIAÇÃO GRATUITA - ' + getServiceName(service).toUpperCase() + '\n\n🔗 Acesse: ' + link + '\n\n📌 ' + nomeCliente + ' - Você está em: ' + getServiceName(service).toUpperCase() + '\nDigite outra opção (1-7) ou 0 para menu principal';
                await enviarWhatsApp(phone, msg);
                break;
            }
            case '7': {
                const msg = '👨‍💼 FALAR COM ESPECIALISTA - ' + getServiceName(service).toUpperCase() + '\n\nNossa equipe está pronta e estou aqui para ajudar' + nomeCliente + '!\n\n📱 WhatsApp: [Fale com nosso especialista](https://wa.me/5521974601812)\n\n📧 E-mail: contato@getvisa.com.br\n\n📌 ' + nomeCliente + ' - Você está em: ' + getServiceName(service).toUpperCase() + '\nDigite outra opção (1-7) ou 0 para menu principal';
                await enviarWhatsApp(phone, msg);
                break;
            }
        }
        return;
    }

    const intencao = detectarIntencao(message);
    console.log('Intenção detectada no submenu:', intencao);

    if (intencao === 'solicitar_ds160' || intencao === 'iniciar_processo') {
        console.log('🚀 Cliente quer o formulário DS-160 (saindo do submenu)');
        const nomeCliente2 = state.nome || 'Cliente';
        const mensagemFormulario = getMensagemFormularioComEspecialista(nomeCliente2);
        await enviarWhatsApp(phone, mensagemFormulario);
        
        try {
            await supabase
                .from('clientes')
                .update({ status: 'formulario_solicitado', updated_at: new Date().toISOString() })
                .eq('telefone', phone);
        } catch (err) {}
        
        state.nivel = 'principal';
        state.service = null;
        userState.set(phone, state);
        return;
    }

    if (intencao && intencao !== 'desconhecida') {
        const resposta = gerarRespostaBot(intencao, state.nome, null);
        await enviarWhatsApp(phone, resposta);
        return;
    }

    // FALLBACK (sem link do WhatsApp)
    const primeiroNomeSub = state?.nome?.split(' ')[0] || 'Cliente';
    const mensagemFallback = `🤔 *Olá ${primeiroNomeSub}!*

Não entendi sua solicitação no menu de ${getServiceName(service).toUpperCase()}. 😅

Mas fique tranquilo(a)! Vamos analisar sua demanda e um especialista entrará em contato em breve.

📧 *E-mail:* contato@getvisa.com.br

💡 *Opções disponíveis neste menu:*
${getSubmenu(service)}

Digite *0* para voltar ao menu principal.`;

    await enviarWhatsApp(phone, mensagemFallback);
}

async function processarMensagem(phone, message) {
    console.log(`📨 processarMensagem: ${phone} -> "${message}"`);
    const telefoneLimpo = limparTelefone(phone);
    if (!telefoneLimpo || telefoneLimpo.length < 10) {
        console.log(`⚠️ Telefone inválido: ${telefoneLimpo}`);
        return;
    }


    const confirmacaoGuia = String(message || '').trim().match(/^RECEBI\s+([A-F0-9]{4})[- ]?([A-F0-9]{4})$/i);
    if (confirmacaoGuia) {
        try {
            const codigo = `${confirmacaoGuia[1]}${confirmacaoGuia[2]}`.toUpperCase();
            const { data: documento, error: documentoError } = await supabase
                .from('form_passaporte_documentos')
                .select('id, status, form_passaporte_id')
                .eq('codigo_confirmacao', codigo)
                .eq('tipo', 'boleto_pf')
                .maybeSingle();

            if (documentoError) throw documentoError;
            if (!documento) return;

            const { data: pedido, error: pedidoError } = await supabase
                .from('form_passaporte')
                .select('telefone, nome')
                .eq('id', documento.form_passaporte_id)
                .maybeSingle();

            if (pedidoError) throw pedidoError;

            const telefoneMensagem = telefoneReal(phone);
            const telefonePedido = telefoneReal(pedido?.telefone);
            if (!telefoneMensagem || !telefonePedido || telefoneMensagem !== telefonePedido) return;

            if (documento.status === 'recebido') {
                await enviarWhatsApp(phone, '✅ O recebimento desta guia já está confirmado. Isso não confirma o pagamento da taxa.');
                return;
            }
            if (documento.status !== 'enviado') return;

            const { data: atualizado, error: atualizacaoError } = await supabase
                .from('form_passaporte_documentos')
                .update({ status: 'recebido', recebido_em: new Date().toISOString() })
                .eq('id', documento.id)
                .eq('status', 'enviado')
                .select('id')
                .maybeSingle();

            if (atualizacaoError) throw atualizacaoError;
            if (atualizado) {
                await enviarWhatsApp(
                    phone,
                    '✅ Recebimento da guia confirmado. Esta confirmação não significa que a taxa da Polícia Federal foi paga; a equipe ainda precisa conferir o pagamento.'
                );
            }
        } catch (error) {
            console.error('Erro ao registrar confirmação de guia de passaporte:', error);
        }
        return;
    }

    // 🆕 Para follow-up automático quando o cliente responde
    try {
        await supabase.from('clientes')
            .update({ followup_parar: true })
            .eq('telefone', telefoneLimpo)
            .eq('followup_parar', false);
    } catch (e) {}

    let cliente = null;
    try {
        const { data, error } = await supabase
            .from('clientes')
            .select('*')
            .eq('telefone', telefoneLimpo)
            .maybeSingle();
        if (!error && data) cliente = data;
    } catch (err) {}

    if (cliente && (cliente.silenciar_bot === true || cliente.tipo_contato === 'contato_pessoal')) {
        console.log(`🔇 Bot silenciado para ${telefoneLimpo} (flag=${cliente.silenciar_bot}, tipo=${cliente.tipo_contato})`);
        return;
    }

    if (cliente && (cliente.tipo_contato === 'cliente' || ['formulario_enviado','agendado_casv','cliente'].includes(cliente.status))) {
        await processarClienteExistente(telefoneLimpo, message, cliente);
        return;
    }

    if (cliente && cliente.tipo_contato === 'lead') {
        await processarLead(telefoneLimpo, message, cliente);
        return;
    }

    let state = userState.get(telefoneLimpo);
    if (!state) {
        state = { step: TRIAGEM_STEPS.PERGUNTAR_TIPO, tipo: null, nome: null, email: null, lastActivity: Date.now() };
        userState.set(telefoneLimpo, state);
    }
    await gerenciarTriagem(telefoneLimpo, message, state);
}

// ============================================================
// HELPERS DE PDF (fora da função, reutilizáveis)
// ============================================================
function formatarDataBR(iso) {
    if (!iso) return '';
    const str = String(iso).trim();
    const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[3]}/${match[2]}/${match[1]}`;
    return str;
}

// ============================================================
// 🆕 Helpers pra normalizar respostas de rádio (case-insensitive)
// ============================================================
function isSim(valor) {
    if (valor === null || valor === undefined) return false;
    const v = String(valor).toLowerCase().trim();
    return v === 'one' || v === 'yes' || v === 'sim' || v === 'true' || v === '1' || v === 's' || v === 'y';
}
function isNao(valor) {
    if (valor === null || valor === undefined) return false;
    const v = String(valor).toLowerCase().trim();
    return v === 'two' || v === 'no' || v === 'nao' || v === 'não' || v === 'false' || v === '0' || v === 'n';
}
function isSELF(valor) {
    return String(valor || '').toUpperCase().trim() === 'SELF';
}
function isOTHER(valor) {
    return String(valor || '').toUpperCase().trim() === 'OTHER';
}
function isSame(valor) {
    return String(valor || '').toUpperCase().trim() === 'SAME';
}
function isProfissional(valor) {
    const v = String(valor || '').toLowerCase().trim();
    return v === 'profissional' || v === 'estudante' || v === 'aposentado' || v === 'dona de casa';
}

function pegarValor(campo, i) {
    if (campo === null || campo === undefined || campo === '') return null;
    if (Array.isArray(campo)) return campo[i] !== undefined && campo[i] !== '' ? campo[i] : null;
    return i === 0 ? campo : null;
}

function tamanho(campo) {
    if (campo === null || campo === undefined || campo === '') return 0;
    if (Array.isArray(campo)) return campo.filter(function(v) { return v !== '' && v !== null; }).length;
    if (typeof campo === 'string' && campo.includes(', ')) {
        return campo.split(', ').filter(function(s) { return s.trim() !== ''; }).length;
    }
    return 1;
}

function pegarValor(campo, i) {
    if (campo === null || campo === undefined || campo === '') return null;
    if (Array.isArray(campo)) return campo[i] !== undefined && campo[i] !== '' ? campo[i] : null;
    if (typeof campo === 'string' && campo.includes(', ')) {
        const partes = campo.split(', ').filter(function(s) { return s.trim() !== ''; });
        return partes[i] !== undefined ? partes[i] : null;
    }
    return i === 0 ? campo : null;
}



function juntarSimples(campo, separador = ', ') {
    if (campo === null || campo === undefined || campo === '') return '';
    if (Array.isArray(campo)) return campo.filter(Boolean).join(separador);
    return String(campo);
}

// ============================================================
// GERADOR DE PDF DO DS-160
// ============================================================
async function gerarPDF_DS160(dados) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ size: 'A4', margin: 40 });
        const buffers = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        doc.on('error', reject);

        doc.font('Helvetica-Bold').fontSize(18).fillColor('#003366').text('Formulário DS-160 - GetVisa Assessoria', { align: 'center' });
        doc.moveDown();

        // 🆕 Quebra página quando o conteúdo ultrapassa o limite
function checkPageBreak(alturaNecessaria) {
    alturaNecessaria = alturaNecessaria || 30;
    if (doc.y + alturaNecessaria > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
    }
}
        
        
        // ============================================================
        // MAPA COMPLETO: campos do form → labels do PDF
        // Os nomes das chaves AQUI precisam bater EXATAMENTE com a lista `secoes`.
        // ============================================================
        const todosCampos = {
            // ============================================================
            // DADOS PESSOAIS
            // ============================================================
            'Consulado/Embaixada': dados.consulado || '',
            'Nome Completo': dados.full_name || dados.nome || '',
            'Outros Sobrenomes': isSim(dados['radio-other-names']) ? `Sim - ${dados.other_surnames || ''}` : 'Não',
            'Gênero': String(dados['radio-genero'] || '').toUpperCase() === 'MALE' ? 'Masculino'
                    : String(dados['radio-genero'] || '').toUpperCase() === 'FEMALE' ? 'Feminino'
                    : dados['radio-genero'] || '',
            'Estado Civil': String(dados.marital_status || '').toUpperCase() === 'MARRIED' ? 'Casado(a)'
                          : String(dados.marital_status || '').toUpperCase() === 'UNION' ? 'União Estável'
                          : String(dados.marital_status || '').toUpperCase() === 'SINGLE' ? 'Solteiro(a)'
                          : String(dados.marital_status || '').toUpperCase() === 'DIVORCED' ? 'Divorciado(a)'
                          : String(dados.marital_status || '').toUpperCase() === 'WIDOWED' ? 'Viúvo(a)'
                          : String(dados.marital_status || '').toUpperCase() === 'SEPARATED' ? 'Separado(a) Judicialmente'
                          : String(dados.marital_status || '').toUpperCase() === 'OTHER' ? 'Outro'
                          : dados.marital_status || '',
            'Data de Nascimento': formatarDataBR(dados.dob),
            'Cidade de Nascimento': dados.birth_city || '',
            'Estado/Província de Nascimento': dados.birth_state || '',
            'País de Nascimento': dados.birth_country || '',
            'Outra Nacionalidade': isSim(dados['radio-other-nat']) ? `Sim - ${dados.other_nat_country || ''}` : 'Não',
            'Residente Permanente de outro país': isSim(dados['radio-resident']) ? `Sim - ${dados.resident_country || ''}` : 'Não',
            'CPF': dados.cpf || '',
            'SSN (Seguro Social EUA)': dados.ssn || 'Não informado',
            'Tax ID (ITIN)': dados.tax_id || 'Não informado',

            // ============================================================
            // INFORMAÇÕES DA VIAGEM
            // ============================================================
            'Propósito da Viagem': String(dados.travel_purpose || '').toUpperCase() === 'BUSINESS_PLEASURE' ? 'Turismo/Negócios (B1/B2)'
                                 : String(dados.travel_purpose || '').toUpperCase() === 'STUDY' ? 'Estudos'
                                 : String(dados.travel_purpose || '').toUpperCase() === 'OTHER' ? 'Outros'
                                 : dados.travel_purpose || '',
            'Planos Específicos de Viagem': isSim(dados['radio-travel-plans']) ? 'Sim' : 'Não',
            'Data de Chegada nos EUA': isSim(dados['radio-travel-plans']) ? formatarDataBR(dados.arrival_date) : '',
            'Locais a Visitar': isSim(dados['radio-travel-plans']) ? (dados.places_to_visit || '') : '',
            'Responsável pelo Pagamento': isSELF(dados['radio-payer']) ? 'Próprio Solicitante'
                                        : isOTHER(dados['radio-payer']) ? 'Outra pessoa/empresa/organização'
                                        : dados['radio-payer'] || '',
            'Nome do Pagador': isOTHER(dados['radio-payer']) ? (dados.payer_name || '') : '',
            'Relação do Pagador com o Solicitante': isOTHER(dados['radio-payer']) ? (dados.payer_relationship || '') : '',
            'Endereço do Pagador': isOTHER(dados['radio-payer']) ? (dados.payer_address || '') : '',
            'Cidade do Pagador': isOTHER(dados['radio-payer']) ? (dados.payer_city || '') : '',
            'Estado do Pagador': isOTHER(dados['radio-payer']) ? (dados.payer_state || '') : '',
            'CEP do Pagador': isOTHER(dados['radio-payer']) ? (dados.payer_zip || '') : '',
            'País do Pagador': isOTHER(dados['radio-payer']) ? (dados.payer_country || '') : '',
            'Telefone do Pagador': isOTHER(dados['radio-payer']) ? (dados.payer_phone || '') : '',
            'Email do Pagador': isOTHER(dados['radio-payer']) ? (dados.payer_email || '') : '',

            // ============================================================
            // ACOMPANHANTES
            // ============================================================
            'Tem Acompanhantes': isSim(dados['radio-companions']) ? 'Sim' : 'Não',
            'Viaja em Grupo': isSim(dados['radio-companions']) && isSim(dados['radio-group-travel']) ? 'Sim' : 'Não',
            'Nome do Grupo': isSim(dados['radio-group-travel']) ? (dados.group_name || '') : '',
            'Acompanhantes': (function() {
                if (!isSim(dados['radio-companions'])) return '';
                if (isSim(dados['radio-group-travel'])) return '';
                const nomes = dados['companion_name[]'];
                const rels = dados['companion_relationship[]'];
                const total = tamanho(nomes);
                if (total === 0) return '';
                const itens = [];
                for (let i = 0; i < total; i++) {
                    const n = pegarValor(nomes, i);
                    if (!n) continue;
                    const r = pegarValor(rels, i) || '(sem relação)';
                    itens.push(`• ${n} — ${r}`);
                }
                return itens.join('\n');
            })(),

            // ============================================================
            // VIAGENS ANTERIORES E VISTOS
            // ============================================================
            'Já esteve nos EUA': isSim(dados['radio-us-travel']) ? 'Sim' : 'Não',
            'Viagens Anteriores': (function() {
                if (!isSim(dados['radio-us-travel'])) return '';
                const datas = dados['us_travel_date[]'];
                const dur = dados['us_travel_duration[]'];
                const total = tamanho(datas);
                if (total === 0) return '';
                const itens = [];
                for (let i = 0; i < total; i++) {
                    const d = pegarValor(datas, i);
                    const n = pegarValor(dur, i);
                    if (!d) continue;
                    itens.push(`• ${formatarDataBR(d)} — ${n || '?'} dias`);
                }
                return itens.join('\n');
            })(),
            'Possui Carteira de Habilitação dos EUA': isSim(dados['radio-us-driver']) ? 'Sim' : 'Não',
            'Número da Habilitação': isSim(dados['radio-us-driver']) ? (dados.us_driver_number || '') : '',
            'Estado da Habilitação': isSim(dados['radio-us-driver']) ? (dados.us_driver_state || '') : '',
            'Já teve visto americano': isSim(dados['radio-visa-issued']) ? 'Sim' : 'Não',
            'Data da Última Emissão do Visto': isSim(dados['radio-visa-issued']) ? formatarDataBR(dados.visa_issued_date) : '',
            'Número do Visto': isSim(dados['radio-visa-issued']) ? (dados.visa_number || '') : '',
            'Mesmo tipo de visto': isSim(dados['radio-same-visa']) ? 'Sim' : 'Não',
            'Mesmo país/cidade da última aplicação': isSim(dados['radio-same-location']) ? 'Sim' : 'Não',
            'Impressões digitais coletadas': isSim(dados['radio-fingerprints']) ? 'Sim' : 'Não',
            'Visto cancelado/revogado': isSim(dados['radio-visa-cancelled']) ? `Sim - ${dados.visa_cancelled_expl || ''}` : 'Não',
            'Visto negado/entrada negada': isSim(dados['radio-visa-refused']) ? `Sim - ${dados.visa_refused_explanation || ''}` : 'Não',
            'Petição de imigração': isSim(dados['radio-petition']) ? `Sim - ${dados.petition_details || ''}` : 'Não',

            // ============================================================
            // ENDEREÇO E CONTATO
            // ============================================================
            'Endereço Residencial': dados.address || '',
            'Cidade': dados.city || '',
            'Estado/Província': dados.state || '',
            'CEP': dados.zip || '',
            'País': dados.country || '',
            'Telefone Principal': dados.phone || dados.telefone || '',
            'Telefone Secundário': dados.phone_secondary || '',
            'Telefone do Trabalho': dados.phone_work || '',
            'Telefones Adicionais': dados.phone_extra || '',
            'E-mail Principal': dados.email || '',
            'E-mails Adicionais': juntarSimples(dados['emails_extra[]']),
            'Redes Sociais': (function() {
                if (!isSim(dados['radio-social'])) return '';
                const plats = dados['social_plataforma[]'];
                const ids = dados['social_identificador[]'];
                const total = tamanho(plats);
                if (total === 0) return '';
                const itens = [];
                for (let i = 0; i < total; i++) {
                    const p = pegarValor(plats, i);
                    const h = pegarValor(ids, i);
                    if (p) itens.push(`${p}: ${h || '(sem handle)'}`);
                }
                return itens.join('\n');
            })(),
            'Presença Adicional em Redes Sociais': dados.social_extra || '',
            'Endereço de Correspondência Igual ao Residencial': isSim(dados['radio-mailing']) ? 'Sim' : 'Não',
            'Endereço de Correspondência': isNao(dados['radio-mailing']) ? (dados.mailing_address || '') : '',
            'Cidade Correspondência': isNao(dados['radio-mailing']) ? (dados.mailing_city || '') : '',
            'Estado Correspondência': isNao(dados['radio-mailing']) ? (dados.mailing_state || '') : '',
            'CEP Correspondência': isNao(dados['radio-mailing']) ? (dados.mailing_zip || '') : '',
            'País Correspondência': isNao(dados['radio-mailing']) ? (dados.mailing_country || '') : '',

            // ============================================================
            // PASSAPORTE
            // ============================================================
            'Número do Passaporte': dados.passport_number || '',
            'País/Autoridade Emissora': dados.passport_country || '',
            'Cidade de Emissão': dados.passport_city || '',
            'Estado de Emissão': dados.passport_state || '',
            'Data de Emissão': formatarDataBR(dados.passport_issue),
            'Data de Validade': formatarDataBR(dados.passport_expiry),
            'Passaporte Perdido/Roubado': isSim(dados['radio-passport-lost']) ? 'Sim' : 'Não',
            'Número do BO/Observações': isSim(dados['radio-passport-lost']) ? (dados.passport_lost_obs || '') : '',
            'Número do Passaporte Perdido': isSim(dados['radio-passport-lost']) ? (dados.passport_lost_number || '') : '',
            'Data do Ocorrido': isSim(dados['radio-passport-lost']) ? formatarDataBR(dados.passport_lost_date) : '',
            'Local do Ocorrido': isSim(dados['radio-passport-lost']) ? (dados.passport_lost_location || '') : '',

            // ============================================================
            // CONTATO NOS EUA
            // ============================================================
            'Pessoa de Contato nos EUA': dados.us_contact_name || '',
            'Organização nos EUA': dados.us_contact_org || '',
            'Relação com o Contato': dados.us_contact_relationship || '',
            'Endereço nos EUA': dados.us_contact_address || '',
            'Telefone nos EUA': dados.us_contact_phone || '',
            'Email nos EUA': dados.us_contact_email || '',

            // ============================================================
            // INFORMAÇÕES FAMILIARES
            // ============================================================
            'Nome do Pai': dados.father_name || '',
            'Data de Nascimento do Pai': formatarDataBR(dados.father_dob),
            'Pai nos EUA': String(dados.father_in_us || '').toUpperCase() === 'YES' ? 'Sim' : 'Não',
            'Situação do Pai nos EUA': String(dados.father_in_us || '').toUpperCase() === 'YES' ? (dados.father_status || '') : '',
            'Nome da Mãe': dados.mother_name || '',
            'Data de Nascimento da Mãe': formatarDataBR(dados.mother_dob),
            'Mãe nos EUA': String(dados.mother_in_us || '').toUpperCase() === 'YES' ? 'Sim' : 'Não',
            'Situação da Mãe nos EUA': String(dados.mother_in_us || '').toUpperCase() === 'YES' ? (dados.mother_status || '') : '',
            'Parentes Diretos nos EUA': isSim(dados['radio-immediate-relatives']) ? 'Sim' : 'Não',
            'Detalhes dos Parentes Diretos': (function() {
                if (!isSim(dados['radio-immediate-relatives'])) return '';
                const nomes = dados['immediate_relative_name[]'];
                const rels = dados['immediate_relative_relationship[]'];
                const st = dados['immediate_relative_status[]'];
                const total = tamanho(nomes);
                if (total === 0) return '';
                const itens = [];
                for (let i = 0; i < total; i++) {
                    const n = pegarValor(nomes, i);
                    if (!n) continue;
                    const r = pegarValor(rels, i) || '';
                    const s = pegarValor(st, i) || '';
                    itens.push(`• ${n} (${r} - ${s})`);
                }
                return itens.join('\n');
            })(),
            'Outros Parentes nos EUA': isSim(dados['radio-other-relatives']) ? `Sim - ${dados.other_relatives_desc || ''}` : 'Não',
            'Nome do Cônjuge/Ex-Cônjuge': dados.spouse_name || '',
            'Data de Nascimento do Cônjuge': formatarDataBR(dados.spouse_dob),
            'Nacionalidade do Cônjuge': dados.spouse_nationality || '',
            'Cidade de Nascimento do Cônjuge': dados.spouse_birth_city || '',
            'País de Nascimento do Cônjuge': dados.spouse_birth_country || '',
            'Endereço do Cônjuge': isSame(dados['radio-spouse-address']) ? 'Mesmo endereço' : (dados.spouse_address || ''),
            'Cidade do Cônjuge': !isSame(dados['radio-spouse-address']) ? (dados.spouse_address_city || '') : '',
            'Estado do Cônjuge': !isSame(dados['radio-spouse-address']) ? (dados.spouse_address_state || '') : '',
            'CEP do Cônjuge': !isSame(dados['radio-spouse-address']) ? (dados.spouse_address_zip || '') : '',
            'País do Cônjuge': !isSame(dados['radio-spouse-address']) ? (dados.spouse_address_country || '') : '',

            // ============================================================
            // TRABALHO E EDUCAÇÃO
            // ============================================================
            'Ocupação Principal': dados['radio-occupation'] || '',
            'Empregador/Instituição': dados.employer_name || '',
            'Endereço do Empregador': dados.employer_address || '',
            'Cidade do Empregador': dados.employer_city || '',
            'Estado do Empregador': dados.employer_state || '',
            'CEP do Empregador': dados.employer_zip || '',
            'País do Empregador': dados.employer_country || '',
            'Telefone do Empregador': dados.employer_phone || '',
            'Data de Início no Emprego': formatarDataBR(dados.employer_start),
            'Renda Mensal': dados.employer_income || '',
            'Descrição das Funções': dados.employer_duties || '',

            'Outras Ocupações': (function() {
                const nomes = dados['other_employer_name[]'];
                const total = tamanho(nomes);
                if (total === 0) return '';
                const itens = [];
                for (let i = 0; i < total; i++) {
                    const nome = pegarValor(nomes, i);
                    if (!nome) continue;
                    const linhas = [
                        `• ${nome}`,
                        pegarValor(dados['other_employer_address[]'], i) ? `   Endereço: ${pegarValor(dados['other_employer_address[]'], i)}` : null,
                        pegarValor(dados['other_employer_city[]'], i) ? `   Cidade: ${pegarValor(dados['other_employer_city[]'], i)}` : null,
                        pegarValor(dados['other_employer_state[]'], i) ? `   Estado: ${pegarValor(dados['other_employer_state[]'], i)}` : null,
                        pegarValor(dados['other_employer_zip[]'], i) ? `   CEP: ${pegarValor(dados['other_employer_zip[]'], i)}` : null,
                        pegarValor(dados['other_employer_phone[]'], i) ? `   Telefone: ${pegarValor(dados['other_employer_phone[]'], i)}` : null,
                        pegarValor(dados['other_employer_start[]'], i) ? `   Data Início: ${formatarDataBR(pegarValor(dados['other_employer_start[]'], i))}` : null,
                        pegarValor(dados['other_employer_income[]'], i) ? `   Renda: ${pegarValor(dados['other_employer_income[]'], i)}` : null,
                        pegarValor(dados['other_employer_duties[]'], i) ? `   Funções: ${pegarValor(dados['other_employer_duties[]'], i)}` : null
                    ].filter(Boolean);
                    itens.push(linhas.join('\n'));
                }
                return itens.join('\n\n');
            })(),

            'Empregos Anteriores': (function() {
                const nomes = dados['prev_employer_name[]'];
                const total = tamanho(nomes);
                if (total === 0) return '';
                const itens = [];
                for (let i = 0; i < total; i++) {
                    const nome = pegarValor(nomes, i);
                    if (!nome) continue;
                    const linhas = [
                        `• ${nome}`,
                        pegarValor(dados['prev_employer_address[]'], i) ? `   Endereço: ${pegarValor(dados['prev_employer_address[]'], i)}` : null,
                        pegarValor(dados['prev_employer_city[]'], i) ? `   Cidade: ${pegarValor(dados['prev_employer_city[]'], i)}` : null,
                        pegarValor(dados['prev_employer_state[]'], i) ? `   Estado: ${pegarValor(dados['prev_employer_state[]'], i)}` : null,
                        pegarValor(dados['prev_employer_zip[]'], i) ? `   CEP: ${pegarValor(dados['prev_employer_zip[]'], i)}` : null,
                        pegarValor(dados['prev_employer_phone[]'], i) ? `   Telefone: ${pegarValor(dados['prev_employer_phone[]'], i)}` : null,
                        pegarValor(dados['prev_employer_job[]'], i) ? `   Cargo: ${pegarValor(dados['prev_employer_job[]'], i)}` : null,
                        pegarValor(dados['prev_employer_supervisor[]'], i) ? `   Supervisor: ${pegarValor(dados['prev_employer_supervisor[]'], i)}` : null,
                        pegarValor(dados['prev_employer_start[]'], i) ? `   Data Início: ${formatarDataBR(pegarValor(dados['prev_employer_start[]'], i))}` : null,
                        pegarValor(dados['prev_employer_end[]'], i) ? `   Data Fim: ${formatarDataBR(pegarValor(dados['prev_employer_end[]'], i))}` : null,
                        pegarValor(dados['prev_employer_duties[]'], i) ? `   Funções: ${pegarValor(dados['prev_employer_duties[]'], i)}` : null
                    ].filter(Boolean);
                    itens.push(linhas.join('\n'));
                }
                return itens.join('\n\n');
            })(),

            'Cursos/Educação': (function() {
                const nomes = dados['edu_institution[]'];
                const total = tamanho(nomes);
                if (total === 0) return '';
                const itens = [];
                for (let i = 0; i < total; i++) {
                    const nome = pegarValor(nomes, i);
                    if (!nome) continue;
                    const linhas = [
                        `• ${nome}`,
                        pegarValor(dados['edu_address[]'], i) ? `   Endereço: ${pegarValor(dados['edu_address[]'], i)}` : null,
                        pegarValor(dados['edu_city[]'], i) ? `   Cidade: ${pegarValor(dados['edu_city[]'], i)}` : null,
                        pegarValor(dados['edu_state[]'], i) ? `   Estado: ${pegarValor(dados['edu_state[]'], i)}` : null,
                        pegarValor(dados['edu_course[]'], i) ? `   Curso: ${pegarValor(dados['edu_course[]'], i)}` : null,
                        pegarValor(dados['edu_start[]'], i) ? `   Data Início: ${formatarDataBR(pegarValor(dados['edu_start[]'], i))}` : null,
                        pegarValor(dados['edu_end[]'], i) ? `   Data Conclusão: ${formatarDataBR(pegarValor(dados['edu_end[]'], i))}` : null
                    ].filter(Boolean);
                    itens.push(linhas.join('\n'));
                }
                return itens.join('\n\n');
            })(),

            'Idiomas (além do Português)': juntarSimples(dados['languages[]']),
            'Países Visitados (últimos 5 anos)': juntarSimples(dados['traveled_countries[]']),
            'Treinamento Especializado': isSim(dados['radio-specialized']) ? `Sim - ${dados.specialized_description || ''}` : 'Não',
            'Serviço Militar': isSim(dados['radio-military']) ? 'Sim' : 'Não',
            'Ramo Militar': isSim(dados['radio-military']) ? (dados.military_branch || '') : '',
            'Patente Militar': isSim(dados['radio-military']) ? (dados.military_rank || '') : '',
            'Especialidade Militar': isSim(dados['radio-military']) ? (dados.military_specialty || '') : '',
            'Data de Início no Serviço Militar': isSim(dados['radio-military']) ? formatarDataBR(dados.military_start) : '',
            'Data de Saída do Serviço Militar': isSim(dados['radio-military']) ? formatarDataBR(dados.military_end) : '',

            // ============================================================
            // SEGURANÇA
            // ============================================================
            'Preso ou Condenado': isSim(dados['radio-arrested']) ? `Sim - ${dados.arrested_explanation || ''}` : 'Não',
            'Deportado': isSim(dados['radio-deported']) ? `Sim - ${dados.deported_explanation || ''}` : 'Não'
        };

        // ============================================================
        // ESCREVE AS SEÇÕES NO PDF
        // ============================================================
        function writeSection(title, campos) {
    checkPageBreak(60);
    doc.moveDown(1);
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#003366').text(title, { underline: true });
    doc.moveDown(0.5);
    let has = false;
    for (const [label, value] of Object.entries(campos)) {
        if (value === undefined || value === null || value === '' || value === 'Não informado') continue;
        has = true;
        const valorStr = String(value);
        if (valorStr.indexOf('\n') !== -1) {
            checkPageBreak(40);
            doc.font('Helvetica-Bold').fontSize(10).fillColor('#003366').text(`• ${label}:`);
            const linhas = valorStr.split('\n');
            for (let k = 0; k < linhas.length; k++) {
                const linha = linhas[k];
                if (linha.trim() === '') { doc.moveDown(0.2); continue; }
                checkPageBreak(15);
                doc.font('Helvetica').fontSize(10).fillColor('#000000').text('     ' + linha);
            }
            doc.moveDown(0.3);
        } else {
            checkPageBreak(15);
            doc.font('Helvetica').fontSize(10).fillColor('#000000').text(`• ${label}: ${valorStr}`);
        }
    }
    if (!has) {
        checkPageBreak(15);
        doc.font('Helvetica').fontSize(10).fillColor('#000000').text('(Nenhuma informação preenchida)');
    }
}

        // ============================================================
        // SEÇÕES DO PDF — ORDEM E QUAIS CAMPOS APARECEM
        // As chaves AQUI precisam bater EXATAMENTE com as chaves do `todosCampos` acima.
        // ============================================================
        const secoes = {
            'Dados Pessoais': [
                'Consulado/Embaixada','Nome Completo','Outros Sobrenomes','Gênero','Estado Civil',
                'Data de Nascimento','Cidade de Nascimento','Estado/Província de Nascimento','País de Nascimento',
                'Outra Nacionalidade','Residente Permanente de outro país','CPF','SSN (Seguro Social EUA)','Tax ID (ITIN)'
            ],
            'Informacoes da Viagem': [
                'Propósito da Viagem','Planos Específicos de Viagem','Data de Chegada nos EUA','Locais a Visitar',
                'Responsável pelo Pagamento','Nome do Pagador','Relação do Pagador com o Solicitante',
                'Endereço do Pagador','Cidade do Pagador','Estado do Pagador','CEP do Pagador','País do Pagador',
                'Telefone do Pagador','Email do Pagador'
            ],
            'Acompanhantes': [
                'Tem Acompanhantes','Viaja em Grupo','Nome do Grupo','Acompanhantes'
            ],
            'Viagens Anteriores e Vistos': [
                'Já esteve nos EUA','Viagens Anteriores','Possui Carteira de Habilitação dos EUA',
                'Número da Habilitação','Estado da Habilitação','Já teve visto americano',
                'Data da Última Emissão do Visto','Número do Visto','Mesmo tipo de visto',
                'Mesmo país/cidade da última aplicação','Impressões digitais coletadas',
                'Visto cancelado/revogado','Visto negado/entrada negada','Petição de imigração'
            ],
            'Endereco e Contato': [
                'Endereço Residencial','Cidade','Estado/Província','CEP','País',
                'Telefone Principal','Telefone Secundário','Telefone do Trabalho','Telefones Adicionais',
                'E-mail Principal','E-mails Adicionais','Redes Sociais','Presença Adicional em Redes Sociais',
                'Endereço de Correspondência Igual ao Residencial','Endereço de Correspondência',
                'Cidade Correspondência','Estado Correspondência','CEP Correspondência','País Correspondência'
            ],
            'Passaporte': [
                'Número do Passaporte','País/Autoridade Emissora','Cidade de Emissão','Estado de Emissão',
                'Data de Emissão','Data de Validade','Passaporte Perdido/Roubado','Número do BO/Observações',
                'Número do Passaporte Perdido','Data do Ocorrido','Local do Ocorrido'
            ],
            'Contato nos EUA': [
                'Pessoa de Contato nos EUA','Organização nos EUA','Relação com o Contato',
                'Endereço nos EUA','Telefone nos EUA','Email nos EUA'
            ],
            'Informacoes Familiares': [
                'Nome do Pai','Data de Nascimento do Pai','Pai nos EUA','Situação do Pai nos EUA',
                'Nome da Mãe','Data de Nascimento da Mãe','Mãe nos EUA','Situação da Mãe nos EUA',
                'Parentes Diretos nos EUA','Detalhes dos Parentes Diretos','Outros Parentes nos EUA',
                'Nome do Cônjuge/Ex-Cônjuge','Data de Nascimento do Cônjuge','Nacionalidade do Cônjuge',
                'Cidade de Nascimento do Cônjuge','País de Nascimento do Cônjuge','Endereço do Cônjuge',
                'Cidade do Cônjuge','Estado do Cônjuge','CEP do Cônjuge','País do Cônjuge'
            ],
            'Trabalho e Educacao': [
                'Ocupação Principal','Empregador/Instituição','Endereço do Empregador','Cidade do Empregador',
                'Estado do Empregador','CEP do Empregador','País do Empregador','Telefone do Empregador',
                'Data de Início no Emprego','Renda Mensal','Descrição das Funções',
                'Outras Ocupações','Empregos Anteriores','Cursos/Educação',
                'Idiomas (além do Português)','Países Visitados (últimos 5 anos)',
                'Treinamento Especializado','Serviço Militar','Ramo Militar','Patente Militar',
                'Especialidade Militar','Data de Início no Serviço Militar','Data de Saída do Serviço Militar'
            ],
            'Seguranca': [
                'Preso ou Condenado','Deportado'
            ]
        };

        // ============================================================
        // GERA AS SEÇÕES NO PDF
        // ============================================================
        for (const [titulo, campos] of Object.entries(secoes)) {
            const filtered = {};
            for (const campo of campos) {
                if (todosCampos[campo]) filtered[campo] = todosCampos[campo];
            }
            writeSection(titulo, filtered);
            doc.moveDown(0.5);
        }
        // ============================================================
        // APÊNDICE — HISTÓRICO DE ALTERAÇÕES (Fase 3)
        // ============================================================
        const historico = dados.__historico_alteracoes;
        if (Array.isArray(historico) && historico.length > 0) {
            doc.addPage();

            doc.font('Helvetica-Bold').fontSize(16).fillColor('#003366')
                .text('APÊNDICE — Histórico de Alterações', { align: 'center' });
            doc.moveDown(0.3);
            doc.font('Helvetica').fontSize(10).fillColor('#666')
                .text('Documento complementar ao DS-160. Lista as alterações aprovadas após o envio original.', { align: 'center' });
            doc.moveDown(1);

            historico.forEach((h, idx) => {
                doc.font('Helvetica-Bold').fontSize(12).fillColor('#003366')
                    .text(`Alteração #${idx + 1} — ${h.campo_label || h.campo}`);
                doc.moveDown(0.3);

                doc.font('Helvetica').fontSize(10).fillColor('#000000');
                doc.text(`• Campo: ${h.campo_label || h.campo}`);
                doc.text(`• Valor original: ${h.de ? formatarDataBR(h.de) : '(vazio)'}`);
                doc.text(`• Valor novo: ${formatarDataBR(h.para) || '(vazio)'}`);

                if (h.motivo) {
                    doc.text(`• Motivo informado pelo cliente: ${h.motivo}`);
                }

                if (h.observacao_especialista) {
                    doc.text(`• Observação do especialista: ${h.observacao_especialista}`);
                }

                if (h.aprovado_em) {
                    const data = new Date(h.aprovado_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
                    doc.text(`• Aprovado em: ${data}`);
                }

                doc.moveDown(0.8);

                // Linha separadora
                doc.moveTo(40, doc.y).lineTo(555, doc.y).strokeColor('#e9ecef').stroke();
                doc.moveDown(0.5);
            });
            
        }

        doc.end();
    });
}

// ============================================================
// 12. ROTAS DA API
// ============================================================
app.post('/api/admin/login', (req, res) => {
    const chaveRecebida = req.body?.apiKey;
    const chaveConfigurada = auth.ADMIN_API_KEY;

    if (typeof chaveRecebida !== 'string' || typeof chaveConfigurada !== 'string') {
        return res.status(401).json({
            success: false,
            message: 'Chave inválida.'
        });
    }

    const recebida = Buffer.from(chaveRecebida);
    const configurada = Buffer.from(chaveConfigurada);

    if (
        recebida.length !== configurada.length ||
        !require('crypto').timingSafeEqual(recebida, configurada)
    ) {
        return res.status(401).json({
            success: false,
            message: 'Chave inválida.'
        });
    }

    if (!req.session) {
        return res.status(500).json({
            success: false,
            message: 'Sessão indisponível.'
        });
    }

    req.session.regenerate((erro) => {
        if (erro) {
            console.error('Erro ao iniciar sessão administrativa.');
            return res.status(500).json({
                success: false,
                message: 'Não foi possível iniciar a sessão.'
            });
        }

        req.session.admin = {
            authenticated: true,
            loginAt: new Date().toISOString()
        };

        req.session.save((erroAoSalvar) => {
            if (erroAoSalvar) {
                console.error('Erro ao salvar sessão administrativa.');
                return res.status(500).json({
                    success: false,
                    message: 'Não foi possível salvar a sessão.'
                });
            }

            return res.json({ success: true });
        });
    });
});

app.get('/admin.html', auth.verificarAdmin, (req, res) => {
    const p = path.join(__dirname, 'public', 'admin.html');
    if (fs.existsSync(p)) res.sendFile(p);
    else res.send('<h1>🔐 Admin Panel</h1><p>Arquivo admin.html não encontrado.</p>');
});

app.get('/painel.html', auth.verificarAdmin, (req, res) => {
    const p = path.join(__dirname, 'public', 'painel-clientes.html');
    if (fs.existsSync(p)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(p);
    } else res.send('<h1>📊 Painel</h1><p>Arquivo painel-clientes.html não encontrado.</p>');
});

app.get('/painel-solicitacoes', auth.verificarAdmin, (req, res) => {
    const p = path.join(__dirname, 'public', 'painel-solicitacoes.html');
    if (fs.existsSync(p)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(p);
    } else {
        res.status(404).send('<h1>✏️ Solicitações</h1><p>Arquivo painel-solicitacoes.html não encontrado.</p>');
    }
});


app.get('/painel-reenvios', auth.verificarAdmin, (req, res) => {
    const p = path.join(__dirname, 'public', 'painel-reenvios.html');
    if (fs.existsSync(p)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(p);
    } else {
        res.status(404).send('<h1>⚠️ Reenvios</h1><p>Arquivo painel-reenvios.html não encontrado.</p>');
    }
});


app.get('/painel', auth.verificarAdmin, (req, res) => {
    const p = path.join(__dirname, 'public', 'painel-clientes.html');
    if (fs.existsSync(p)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(p);
    } else {
        const fallback = path.join(__dirname, 'public', 'painel-novo.html');
        if (fs.existsSync(fallback)) res.sendFile(fallback);
        else res.status(404).send('<h1>📊 Painel de Clientes</h1><p>Nenhum arquivo encontrado.</p>');
    }
});

app.get('/painel-antigo', auth.verificarAdmin, (req, res) => res.redirect('/painel'));
app.get('/dashboard-antigo', auth.verificarAdmin, (req, res) => res.redirect('/painel'));

app.get('/login', (req, res) => {
    const p = path.join(__dirname, 'public', 'login.html');
    if (fs.existsSync(p)) res.sendFile(p);
    else res.send(`
        <h1>🔐 GetVisa - Login</h1>
        <form action="/api/admin/login" method="POST">
            <input type="password" name="apiKey" placeholder="Digite sua chave">
            <button type="submit">Entrar</button>
        </form>

    `);
});

app.get('/', auth.verificarAdmin, (req, res) => {
    const p = path.join(__dirname, 'public', 'index.html');
    if (fs.existsSync(p)) res.sendFile(p);
    else res.redirect('/admin-login.html');
});

app.get('/dashboard', auth.verificarAdmin, (req, res) => {
    const p = path.join(__dirname, 'public', 'dashboard-novo.html');
    if (fs.existsSync(p)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(p);
    } else {
        const f = path.join(__dirname, 'public', 'dashboard.html');
        if (fs.existsSync(f)) res.sendFile(f);
        else res.status(404).send('<h1>📊 Dashboard</h1><p>Arquivo não encontrado.</p>');
    }
});

app.get('/agendamentos', auth.verificarAdmin, (req, res) => {
    const p = path.join(__dirname, 'public', 'admin-login.html');
    if (fs.existsSync(p)) res.sendFile(p);
    else res.status(404).send('<h1>📅 Agendamentos</h1><p>Arquivo admin-login.html não encontrado.</p>');
});


app.get('/formulario-ds160', (req, res) => {
    const p = path.join(__dirname, 'public', 'formulario-ds160.html');
    if (fs.existsSync(p)) res.sendFile(p);
    else res.status(404).send('<h1>Formulário não encontrado</h1>');
});

app.get('/formulario-passaporte', (req, res) => {
    const p = path.join(__dirname, 'public', 'formulario-passaporte.html');
    if (fs.existsSync(p)) res.sendFile(p);
    else res.status(404).send('<h1>Formulário não encontrado</h1>');
});


app.get('/meu-processo', (req, res) => {
    const p = path.join(__dirname, 'public', 'meu-processo.html');
    if (fs.existsSync(p)) res.sendFile(p);
    else res.status(404).send('<h1>Portal não encontrado</h1>');
});

function extractFormFields(data) {
    const full_name = data.full_name || data.nome || data['text-84'] || data.fullName || data.name || '';
    const email = data.email || data['email-1'] || data.emailAddress || '';
    const telefone = data.telefone_whatsapp || data.telefone || data['text-77'] || data['phone-1'] || data.phone || '';
    const consulado = data.consulado_cidade || data.consulado || data['text-88'] || data.consulate || '';
    const cpf = data.cpf || '';
    let nomeEncontrado = full_name;
    if (!nomeEncontrado) {
        for (const [key, value] of Object.entries(data)) {
            if (typeof value === 'string' && value.length > 3 && value.length < 100) {
                const words = value.trim().split(/\s+/);
                if (words.length >= 2 && words.every(w => w.length > 1)) {
                    nomeEncontrado = value;
                    break;
                }
            }
        }
    }
    return { full_name: nomeEncontrado, email, telefone, consulado, cpf };
}


// ============================================================
// DIFF: compara form_ds160 atual com o que o cliente tentou reenviar
// ============================================================
function calcularDiff(formAntigo, formNovo) {
    const camposPraComparar = {
        'full_name': 'Nome Completo',
        'email': 'E-mail',
        'phone': 'Telefone',
        'consulado': 'Consulado',
        'dob': 'Data de Nascimento',
        'birth_city': 'Cidade de Nascimento',
        'birth_state': 'Estado de Nascimento',
        'passport_number': 'Número do Passaporte',
        'passport_issue': 'Emissão do Passaporte',
        'passport_expiry': 'Validade do Passaporte',
        'address': 'Endereço',
        'city': 'Cidade',
        'state': 'Estado',
        'zip': 'CEP',
        'marital_status': 'Estado Civil',
        'radio-occupation': 'Ocupação',
        'employer_name': 'Empregador',
        'phone_secondary': 'Telefone Secundário',
        'us_contact_name': 'Contato nos EUA',
        'us_contact_address': 'Endereço do Contato nos EUA'
    };

    const mudancas = [];
    for (const [campo, label] of Object.entries(camposPraComparar)) {
        const valorAntigo = (formAntigo[campo] || '').toString().trim();
        const valorNovo = (formNovo[campo] || '').toString().trim();

        if (valorAntigo !== valorNovo && (valorAntigo || valorNovo)) {
            mudancas.push({
                campo: label,
                de: valorAntigo || '(vazio)',
                para: valorNovo || '(vazio)'
            });
        }
    }
    return mudancas;
}

// ============================================================
// ROTA: VERIFICAR STATUS DS-160 (leve, sem salvar nada)
// ============================================================
app.post('/api/check-ds160-status', async (req, res) => {
    try {
        const { telefone, cpfUltimos4 } = req.body;
        if (!telefone) {
            return res.status(400).json({ success: false, message: 'Telefone obrigatório' });
        }

        const cleanPhone = limparTelefone(telefone);
        if (!cleanPhone) {
            return res.status(400).json({ success: false, message: 'Telefone inválido' });
        }

        // Busca por telefone (+ cpf_ultimos4 SE veio no body)
        let query = supabase
            .from('clientes')
            .select('id, nome, telefone, cpf, cpf_ultimos4')
            .eq('telefone', cleanPhone);

        if (cpfUltimos4) {
            const cpf4Busca = String(cpfUltimos4).replace(/\D/g, '').slice(-4);
            if (cpf4Busca) query = query.eq('cpf_ultimos4', cpf4Busca);
        }

        const { data: cliente } = await query.maybeSingle();

        if (!cliente) {
            return res.json({ success: true, cliente_existe: false, tem_formulario: false });
        }

        // 🆕 Busca form + contador (usa cliente_id, a coluna correta)
        const { data: form } = await supabase
            .from('form_ds160')
            .select('id, tentativas_reagendamento')
            .eq('cliente_id', cliente.id)
            .maybeSingle();

        const tentativas = form?.tentativas_reagendamento || 0;

        return res.json({
            success: true,
            cliente_existe: true,
            tem_formulario: !!form,
            nome_cliente: cliente.nome || null,
            tentativas_reagendamento: tentativas,
            limite_atingido: tentativas >= 3
        });
    } catch (error) {
        console.error('❌ Erro em check-ds160-status:', error);
        return res.status(500).json({ success: false, message: 'Erro ao verificar status' });
    }
});

// ============================================================
// ROTA: LISTA DE REENVIOS PENDENTES (painel admin)
// ============================================================
app.get('/api/admin/reenvios-pendentes', auth.verificarAdmin, async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('form_ds160_reenvios')
            .select('*')
            .eq('tratado', false)
            .order('created_at', { ascending: false });

        if (error) return res.status(500).json({ success: false, error: error.message });

        // Enriquece com dados do cliente + diff
        const enriquecidos = await Promise.all(
            (data || []).map(async (reenvio) => {
                const { data: cliente } = await supabase
                    .from('clientes')
                    .select('id, nome, telefone, email, consulado')
                    .eq('id', reenvio.id_cliente)
                    .maybeSingle();

                const { data: formAtual } = await supabase
                    .from('form_ds160')
                    .select('dados_formulario')
                    .eq('id_cliente', reenvio.id_cliente)
                    .maybeSingle();

                                const diff = calcularDiff(
                    formAtual?.dados_formulario || {},
                    reenvio.dados_formulario || {}
                );

                // 🆕 FASE 2 — Análise automática da ação recomendada
                let analise = null;
                try {
                    analise = await calcularAcaoReenvio(reenvio.id_cliente);
                } catch (e) {
                    console.error('Erro ao calcular análise:', e);
                }

                return {
                    id: reenvio.id,
                    id_cliente: reenvio.id_cliente,
                    created_at: reenvio.created_at,
                    ip: reenvio.ip,
                    user_agent: reenvio.user_agent,
                    cliente: cliente || null,
                    diff: diff,
                    total_mudancas: diff.length,
                    analise: analise
                };
            })
        );

        res.json({ success: true, reenvios: enriquecidos, total: enriquecidos.length });
    } catch (error) {
        console.error('❌ Erro em reenvios-pendentes:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// ROTA: MARCAR REENVIO COMO TRATADO
// ============================================================
app.post('/api/admin/reenvios/:id/tratar', auth.verificarAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const { observacao } = req.body || {};

        const { error } = await supabase
            .from('form_ds160_reenvios')
            .update({
                tratado: true,
                tratado_em: new Date().toISOString(),
                tratado_por: 'admin',
                observacao_especialista: observacao || ''
            })
            .eq('id', id);

        if (error) return res.status(500).json({ success: false, error: error.message });
        res.json({ success: true, message: 'Reenvio marcado como tratado.' });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// ROTA: CONTADOR DE REENVIOS PENDENTES (badge do dashboard)
// ============================================================
app.get('/api/admin/reenvios/count', auth.verificarAdmin, async (req, res) => {
    try {
        const { count, error } = await supabase
            .from('form_ds160_reenvios')
            .select('*', { count: 'exact', head: true })
            .eq('tratado', false);

        if (error) return res.status(500).json({ success: false, error: error.message });
        res.json({ success: true, count: count || 0 });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// ROTA: CONTADOR DE FORMULÁRIOS DS-160 (badge do dashboard)
// ============================================================
app.get('/api/formularios/ds160/count', auth.verificarAdmin, async (req, res) => {
    try {
        const { count, error } = await supabase
            .from('form_ds160')
            .select('*', { count: 'exact', head: true });

        if (error) return res.status(500).json({ success: false, error: error.message });
        res.json({ success: true, count: count || 0 });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// PORTAL DO CLIENTE — Endpoints
// ============================================================

// ============================================================
// PORTAL DO CLIENTE — Login por CPF + Data de Nascimento (NOVO)
// ============================================================
app.post('/api/portal/login', rateLimitLogin, async (req, res) => {
    try {
        const { cpf, dataNascimento } = req.body || {};

        if (!cpf || !dataNascimento) {
            return res.status(400).json({ success: false, message: 'CPF e Data de Nascimento são obrigatórios' });
        }

        // Limpa o CPF (tira pontos e traços) para garantir 11 dígitos
        const cpfLimpo = String(cpf).replace(/\D/g, '');

        if (cpfLimpo.length !== 11) {
            registrarFalhaLogin(req._ipPortal);
            return res.status(400).json({ success: false, message: 'CPF inválido' });
        }

        // Formata o CPF pro padrão do banco (se o banco usa formatação)
        const cpfFormatado = cpfLimpo.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');

        // Valida e formata a data (espera YYYY-MM-DD ou DD/MM/YYYY)
        let dataFormatada = String(dataNascimento).trim();
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(dataFormatada)) {
            // Se veio DD/MM/YYYY, converte pra YYYY-MM-DD (formato do banco)
            const [dia, mes, ano] = dataFormatada.split('/');
            dataFormatada = `${ano}-${mes}-${dia}`;
        }

        // Busca por CPF (tenta formatado e limpo, pra cobrir inconsistências do banco)
        const { data: cliente } = await supabase
            .from('clientes')
            .select('id, nome, telefone, cpf, data_nascimento')
            .or(`cpf.eq.${cpfFormatado},cpf.eq.${cpfLimpo}`)
            .eq('data_nascimento', dataFormatada)
            .maybeSingle();

        if (!cliente) {
            registrarFalhaLogin(req._ipPortal);
            console.log(`❌ Login portal falhou: CPF ${cpfFormatado} + data ${dataFormatada} não encontrados`);
            return res.status(401).json({ success: false, message: 'Dados não conferem. Verifique e tente novamente.' });
        }

        // Sucesso — gera token
        limparTentativasLogin(req._ipPortal);
        const token = gerarTokenPortal();
        const expiraEm = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        await supabase.from('portal_acessos').insert({
            id_cliente: cliente.id,
            telefone: cliente.telefone, // guarda o telefone real do cliente que logou
            token,
            ip: req._ipPortal,
            user_agent: req.headers['user-agent'] || 'desconhecido',
            expira_em: expiraEm,
            ativo: true
        });

        console.log(`✅ Login portal: ${cliente.nome} (CPF ${cpfFormatado})`);

        return res.json({
            success: true,
            token,
            nome: cliente.nome,
            expira_em: expiraEm
        });
    } catch (error) {
        console.error('❌ Erro no login portal:', error);
        return res.status(500).json({ success: false, message: 'Erro interno' });
    }
});

// Elegibilidade DS-160 calculada no servidor; o portal nunca decide sozinho.
function dataCalendarioDS160(valor) {
    const texto = String(valor || '').trim();
    let m = texto.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    let ano, mes, dia;
    if (m) [, ano, mes, dia] = m;
    else {
        m = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (!m) return null;
        [, dia, mes, ano] = m;
    }
    ano = Number(ano); mes = Number(mes); dia = Number(dia);
    const utc = new Date(Date.UTC(ano, mes - 1, dia));
    if (utc.getUTCFullYear() !== ano || utc.getUTCMonth() !== mes - 1 || utc.getUTCDate() !== dia) return null;
    return { ano, mes, dia, utc: Date.UTC(ano, mes - 1, dia), exibicao: `${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${ano}` };
}

function hojeCalendarioSaoPauloDS160() {
    const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date()).map(p => [p.type, p.value]));
    return dataCalendarioDS160(`${partes.year}-${partes.month}-${partes.day}`);
}

function resultadoElegibilidadeDs160(status, motivo, extras = {}) {
    return { status, permitir_solicitacao: status === 'permitir', encaminhar_equipe: status === 'encaminhar_equipe', motivo, ...extras };
}

function interpretarDataHoraAgendamentoCasv(etapa) {
    const valor = etapa?.data_agendado_casv;

    // A coluna é timestamp sem fuso; interpretamos como horário de São Paulo.
    if (valor !== null && valor !== undefined && String(valor).trim()) {
        const texto = String(valor).trim();

        // Se o valor já vier com fuso explícito, respeita esse fuso.
        if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(texto)) {
            const comFuso = new Date(texto);
            return Number.isNaN(comFuso.getTime()) ? null : comFuso;
        }

        const partes = texto.match(
            /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/
        );
        if (!partes) return null;

        const [, ano, mes, dia, hora, minuto, segundo = '00'] = partes;
        const y = Number(ano);
        const mo = Number(mes);
        const d = Number(dia);
        const h = Number(hora);
        const mi = Number(minuto);
        const s = Number(segundo);

        const dataValida = new Date(Date.UTC(y, mo - 1, d));
        if (
            dataValida.getUTCFullYear() !== y ||
            dataValida.getUTCMonth() !== mo - 1 ||
            dataValida.getUTCDate() !== d ||
            h > 23 || mi > 59 || s > 59
        ) return null;

        const resultado = new Date(
            `${ano}-${mes}-${dia}T${hora}:${minuto}:${segundo}-03:00`
        );
        return Number.isNaN(resultado.getTime()) ? null : resultado;
    }

    // Compatibilidade com registros antigos que só têm data e hora no JSON.
    return interpretarDataHoraCasv(etapa?.dados_casv);
}

async function avaliarElegibilidadeDs160(clienteId, etapa, etapaAtual) {
    const [histRes, alteracoesRes, perfilRes, formRes, clienteStatusRes] = await Promise.all([
        supabase.from('ds160_historico_verificacao')
            .select('houve_alteracao_anterior, verificado_em')
            .eq('id_cliente', clienteId)
            .maybeSingle(),
        supabase.from('ds160_alteracoes_concluidas')
            .select('id, concluida_em, origem')
            .eq('id_cliente', clienteId)
            .order('concluida_em', { ascending: false }),
        supabase.from('ds160_atualizacoes_perfil')
            .select('id')
            .eq('id_cliente', clienteId)
            .maybeSingle(),
        supabase.from('form_ds160')
            .select('id, status')
            .eq('id_cliente', clienteId)
            .maybeSingle(),
        supabase.from('clientes')
            .select('status')
            .eq('id', clienteId)
            .maybeSingle()
    ]);

    const erro =
        histRes.error ||
        alteracoesRes.error ||
        perfilRes.error ||
        clienteStatusRes.error ||
        formRes.error;


    if (erro) throw erro;

    const historico = histRes.data;
    const alteracoes = alteracoesRes.data || [];
    const perfilUsado = !!perfilRes.data;
    const houveAlteracao =
        historico?.houve_alteracao_anterior === true ||
        alteracoes.length > 0;

    const dadosAgenda = etapa || {};

    // As colunas timestamp do banco são a fonte principal.
    // O JSON fica como fallback para registros antigos.
    const converterDataAgenda = (valorBanco, valorLegado) => {
        const valor = valorBanco || valorLegado;

        // dataCalendarioDS160 recebe a parte da data, sem o horário do timestamp.
        if (
            typeof valor === 'string' &&
            /^\d{4}-\d{2}-\d{2}[T ]/.test(valor)
        ) {
            return dataCalendarioDS160(valor.slice(0, 10));
        }

        return dataCalendarioDS160(valor);
    };

    const dataCasv = converterDataAgenda(
        dadosAgenda.data_agendado_casv,
        dadosAgenda.dados_casv?.data
    );

    const dataEntrevista = converterDataAgenda(
        dadosAgenda.data_agendado_entrevista,
        dadosAgenda.dados_entrevista?.data
    );

    const agendaEsperada = [
        'agendamento_realizado',
        'treinamento_agendado',
        'treinamento_realizado'
    ].includes(etapaAtual);

    const temDadosAgenda = !!(
        dadosAgenda.data_agendado_casv ||
        dadosAgenda.data_agendado_entrevista ||
        dadosAgenda.dados_casv ||
        dadosAgenda.dados_entrevista
    );

    const statusQueComprovamEnvio = new Set([
        'formulario_enviado',
        'analise_correcoes',
        'abertura_processo',
        'boleto_emitido',
        'boleto_pago',
        'agendamento_realizado',
        'agendado_casv',
        'agendado_entrevista',
        'treinamento_agendado',
        'treinamento_realizado',
        'entrevista_realizada',
        'visto_aprovado',
        'visto_recusado',
        'passaporte_retornado'
    ]);

    const formularioRecebido =
        formRes.data?.status === 'enviado' ||
        (
            formRes.data?.status === 'rascunho' &&
            statusQueComprovamEnvio.has(clienteStatusRes.data?.status)
        );

    if (!formularioRecebido) {
        return resultadoElegibilidadeDs160(
            'encaminhar_equipe',
            'Não foi possível confirmar um DS-160 enviado. Fale com a equipe.'
        );
    }

    if (houveAlteracao) {
        const msg = perfilUsado
            ? 'A atualização única do seu DS-160 já consta como utilizada. Fale com a equipe antes de prosseguir.'
            : 'Já consta uma alteração anterior do DS-160. Fale com a equipe antes de solicitar qualquer nova mudança.';

        return resultadoElegibilidadeDs160('encaminhar_equipe', msg, {
            alteracao_anterior: true,
            novo_ds160_gerado: true,
            atualizacao_numero_perfil_usada: perfilUsado,
            total_alteracoes_registradas: alteracoes.length
        });
    }

    if (perfilUsado) {
        return resultadoElegibilidadeDs160(
            'encaminhar_equipe',
            'A atualização única do seu DS-160 já consta como utilizada. Fale com a equipe antes de prosseguir.'
        );
    }

    if (
        [
            'entrevista_realizada',
            'visto_aprovado',
            'visto_recusado',
            'passaporte_retornado'
        ].includes(etapaAtual)
    ) {
        return resultadoElegibilidadeDs160(
            'encaminhar_equipe',
            'Seu processo chegou a uma etapa que exige análise individual. Fale com a equipe.'
        );
    }

    if ((temDadosAgenda || agendaEsperada) && (!dataCasv || !dataEntrevista)) {
        return resultadoElegibilidadeDs160(
            'encaminhar_equipe',
            'Não foi possível confirmar todas as datas do CASV e da entrevista. A equipe verificará seu agendamento.'
        );
    }

    const hoje = hojeCalendarioSaoPauloDS160();

    if (!hoje) {
        return resultadoElegibilidadeDs160(
            'encaminhar_equipe',
            'Não foi possível verificar as datas do processo. Fale com a equipe.'
        );
    }

    const diasAte = data => data
        ? Math.round((data.utc - hoje.utc) / 86400000)
        : null;

    const diasCasv = diasAte(dataCasv);
    const diasEntrevista = diasAte(dataEntrevista);

    const datas = {
        casv: dataCasv?.exibicao || null,
        entrevista: dataEntrevista?.exibicao || null,
        dias_ate_casv: diasCasv,
        dias_ate_entrevista: diasEntrevista
    };

    if (dataEntrevista && diasEntrevista < 0) {
        return resultadoElegibilidadeDs160(
            'encaminhar_equipe',
            'A data da entrevista já passou. A equipe precisa revisar o processo.',
            { datas }
        );
    }

    // Para a falta ao CASV, usa o timestamp canônico do banco.
    // O helper recorre ao JSON apenas se o timestamp não estiver disponível.
    if (dataCasv && diasCasv <= 0) {
        const casvMarcado = interpretarDataHoraAgendamentoCasv(dadosAgenda);

        if (!casvMarcado) {
            return resultadoElegibilidadeDs160(
                'encaminhar_equipe',
                'Não foi possível confirmar o horário do CASV. A equipe verificará seu agendamento.',
                { datas }
            );
        }

        if (casvMarcado.getTime() <= Date.now()) {
            const { data: falta, error: faltaError } = await supabase
                .from('ds160_faltas_casv')
                .select('id, casv_agendado_em, confirmado_em')
                .eq('id_cliente', clienteId)
                .eq('casv_agendado_em', casvMarcado.toISOString())
                .maybeSingle();

            if (faltaError) throw faltaError;

            if (!falta) {
                return resultadoElegibilidadeDs160(
                    'encaminhar_equipe',
                    'O horário do CASV já passou, mas não há falta confirmada pela equipe. Fale com a equipe para revisar seu caso.',
                    { datas }
                );
            }

            const marco48h =
                casvMarcado.getTime() + 48 * 60 * 60 * 1000;

            if (Date.now() < marco48h) {
                return resultadoElegibilidadeDs160(
                    'bloquear',
                    'A falta ao CASV foi confirmada. A solicitação poderá ser liberada após o prazo de 48 horas contado do horário agendado.',
                    {
                        falta_casv_confirmada: true,
                        marco_48h: new Date(marco48h).toISOString(),
                        datas
                    }
                );
            }

            if (!historico || historico.houve_alteracao_anterior !== false) {
                return resultadoElegibilidadeDs160(
                    'encaminhar_equipe',
                    'Sua solicitação precisa ser tratada diretamente com a equipe. Fale conosco antes de prosseguir.'
                );
            }

            return resultadoElegibilidadeDs160(
                'permitir',
                'Falta ao CASV confirmada pela equipe e prazo de 48 horas cumprido. Você pode solicitar a análise de vários campos do DS-160.',
                {
                    excecao_falta_casv: true,
                    marco_48h: new Date(marco48h).toISOString(),
                    falta_casv_confirmada: true,
                    datas
                }
            );
        }
    }

    if (dataCasv && diasCasv < 0) {
        return resultadoElegibilidadeDs160(
            'encaminhar_equipe',
            'Não foi possível confirmar a falta ao CASV. A equipe verificará seu agendamento.',
            { datas }
        );
    }

    // O bloqueio regular de cinco dias é contado em relação à entrevista.
    if (dataEntrevista && diasEntrevista <= 5) {
        return resultadoElegibilidadeDs160(
            'bloquear',
            `ATENÇÃO: Por causa da data do seu agendamento (${dataEntrevista.exibicao}), alterações no DS-160 precisam ser tratadas diretamente com a equipe. Fale conosco antes de prosseguir.`,
            { datas }
        );
    }

    return resultadoElegibilidadeDs160(
        'permitir',
        'Você pode solicitar a análise de alterações nos campos do seu DS-160.',
        { datas }
    );
}

// 2. MEU PROCESSO — dados do cliente (protegido por token)
app.get('/api/portal/meu-processo', async (req, res) => {
    try {
        const authHeader = req.headers['authorization'] || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;
        
        if (!token) {
            return res.status(401).json({ success: false, message: 'Token não fornecido' });
        }
        
        const { data: acesso } = await supabase
            .from('portal_acessos')
            .select('id, id_cliente, telefone, expira_em, ativo')
            .eq('token', token)
            .eq('ativo', true)
            .maybeSingle();
        
        if (!acesso) {
            return res.status(401).json({ success: false, message: 'Sessão inválida ou expirada' });
        }
        
        if (new Date(acesso.expira_em) < new Date()) {
            await supabase.from('portal_acessos').update({ ativo: false }).eq('id', acesso.id);
            return res.status(401).json({ success: false, message: 'Sessão expirada. Faça login novamente.' });
        }
        
        // Busca dados completos
        const { data: cliente } = await supabase
            .from('clientes')
            .select('id, nome, email, telefone, status, consulado, data_contato, updated_at')
            .eq('id', acesso.id_cliente)
            .maybeSingle();
        
        // Prioriza os vínculos por UUID; telefone fica como fallback legado.
        const buscarEtapaDoCliente = async (coluna, valor) => {
            if (!valor) return null;

            const { data, error } = await supabase
                .from('etapas_processo')
                .select('*')
                .eq(coluna, valor)
                .order('updated_at', { ascending: false })
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (error) throw error;
            return data || null;
        };

        let etapa = await buscarEtapaDoCliente('id_cliente', acesso.id_cliente);
        if (!etapa) {
            etapa = await buscarEtapaDoCliente('cliente_id', acesso.id_cliente);
        }
        if (!etapa && acesso.telefone) {
            etapa = await buscarEtapaDoCliente('cliente_telefone', acesso.telefone);
        }
        
        const { data: form } = await supabase
            .from('form_ds160')
            .select('status, created_at, updated_at, dados_formulario')
            .eq('id_cliente', acesso.id_cliente)
            .maybeSingle();
        
        const { count: reenviosCount } = await supabase
            .from('form_ds160_reenvios')
            .select('*', { count: 'exact', head: true })
            .eq('id_cliente', acesso.id_cliente);
        
                // ============================================================
        // RESOLVE A ETAPA ATUAL — combina etapas_processo + clientes.status
        // (garante que funciona mesmo se só uma das tabelas foi atualizada)
        // ============================================================
                const ordemEtapas = [
            'formulario_enviado', 'analise_correcoes', 'abertura_processo',
            'boleto_emitido', 'boleto_pago', 'agendamento_realizado',
            'treinamento_agendado', 'treinamento_realizado', 'entrevista_realizada', 
            'visto_aprovado', 'passaporte_retornado'
        ];

        const mapaStatusParaEtapa = {
            'lead': 'formulario_enviado',
            'formulario_solicitado': 'formulario_enviado',
            'formulario_enviado': 'formulario_enviado',
            'em_analise': 'analise_correcoes',
            'analise_correcoes': 'analise_correcoes',
            'processo_aberto': 'abertura_processo',
            'boleto_emitido': 'boleto_emitido',
            'boleto_pago': 'boleto_pago',
            'agendado_casv': 'agendamento_realizado',
            'agendamento_realizado': 'agendamento_realizado',
            'treinamento_agendado': 'treinamento_agendado',   // 🆕 ADICIONAR ESTA LINHA
            'treinamento_realizado': 'treinamento_realizado',
            'agendado_entrevista': 'agendamento_realizado',
            'entrevista_realizada': 'entrevista_realizada',
            'visto_aprovado': 'visto_aprovado',
            'visto_recusado': 'visto_recusado',
            'passaporte_retornado': 'passaporte_retornado'
        };

        const etapaDeEtapas = etapa?.etapa_atual || null;
        const etapaDeClientes = mapaStatusParaEtapa[cliente?.status] || null;

        // Pega a etapa MAIS AVANÇADA entre as duas fontes
        let etapaAtual = 'formulario_enviado';
        const idxEtapas = etapaDeEtapas ? ordemEtapas.indexOf(etapaDeEtapas) : -1;
        const idxClientes = etapaDeClientes ? ordemEtapas.indexOf(etapaDeClientes) : -1;

        if (idxEtapas >= idxClientes && idxEtapas >= 0) {
            etapaAtual = etapaDeEtapas;
        } else if (idxClientes >= 0) {
            etapaAtual = etapaDeClientes;
        }

        // Caso especial: visto recusado
        if (cliente?.status === 'visto_recusado' || etapaDeEtapas === 'visto_recusado') {
            etapaAtual = 'visto_recusado';
        }

        console.log(`🔍 Portal etapa: etapas_processo=${etapaDeEtapas}, clientes=${etapaDeClientes}, resolvido=${etapaAtual}`);

        // Monta timeline
        const timeline = [];
        
        const indiceAtual = ordemEtapas.indexOf(etapaAtual);
        for (const etapaId of ordemEtapas) {
            const info = ETAPAS[etapaId] || { label: etapaId };
            const indiceEtapa = ordemEtapas.indexOf(etapaId);
            const dataConclusao = etapa?.[`data_${etapaId}`] || null;
            
            timeline.push({
                id: etapaId,
                label: info.label,
                color: info.color || '#6c757d',
                status: indiceEtapa < indiceAtual ? 'concluida' 
                       : indiceEtapa === indiceAtual ? 'atual' 
                       : 'pendente',
                data_conclusao: dataConclusao
            });
        }
        
        // Verifica visto recusado (rota alternativa)
        if (etapaAtual === 'visto_recusado') {
            timeline.push({
                id: 'visto_recusado',
                label: '❌ Visto Recusado',
                color: '#ef4444',
                status: 'atual',
                data_conclusao: etapa?.data_visto_recusado || null
            });
        }
        
        const elegibilidadeDs160 = await avaliarElegibilidadeDs160(acesso.id_cliente, etapa, etapaAtual);

        return res.json({
            success: true,
            cliente: {
                nome: cliente?.nome || '',
                email: cliente?.email || '',
                telefone: cliente?.telefone || '',
                status: cliente?.status || '',
                consulado: cliente?.consulado || ''
            },
            etapa_atual: etapaAtual,
            etapa_label: ETAPAS[etapaAtual]?.label || etapaAtual,
            timeline,
            agendamentos: {
                casv: etapa?.dados_casv || null,
                entrevista: etapa?.dados_entrevista || null
            },
            elegibilidade_ds160: elegibilidadeDs160,
            formulario: {
                                enviado: !!form,
                status: form?.status || null,
                data_envio: form?.created_at || null,
                dados: form?.dados_formulario || null
            },
            reenvios: {
                total: reenviosCount || 0,
                ultimo: null
            }
        });
    } catch (error) {
        console.error('❌ Erro em /portal/meu-processo:', error);
        return res.status(500).json({ success: false, message: 'Erro interno' });
    }
});

// ⚠️ TEMPORÁRIO — Baixa o PDF do DS-160 de um cliente já salvo
app.get('/api/admin/baixar-pdf/:telefone', auth.verificarAdmin, async (req, res) => {
    try {
        const telefone = limparTelefone(req.params.telefone);

        const { data: cliente } = await supabase
            .from('clientes')
            .select('id, nome, telefone')
            .eq('telefone', telefone)
            .maybeSingle();

        if (!cliente) return res.status(404).send('Cliente não encontrado');

        const { data: form } = await supabase
            .from('form_ds160')
            .select('status, created_at, updated_at, dados_formulario')
            .eq('id_cliente', cliente.id)
            .maybeSingle();

        if (!form) return res.status(404).send('Form não encontrado');

        const dados = form.dados_formulario;
        const nomeCliente = dados.full_name || cliente.nome || 'cliente';

        const pdfBuffer = await gerarPDF_DS160(dados);

        const nomeArquivo = `DS160_${nomeCliente.replace(/[^a-zA-Z0-9]/g,'_')}.pdf`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${nomeArquivo}"`);
        res.send(pdfBuffer);
    } catch (error) {
        console.error('❌ Erro ao baixar PDF:', error);
        res.status(500).send('Erro ao gerar PDF: ' + error.message);
    }
});

// 3. LOGOUT — invalida token
app.post('/api/portal/logout', async (req, res) => {
    try {
        const authHeader = req.headers['authorization'] || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;
        
        if (token) {
            await supabase.from('portal_acessos').update({ ativo: false }).eq('token', token);
        }
        
        return res.json({ success: true });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Erro interno' });
    }
});


// ============================================================
// FASE 2 — ANÁLISE AUTOMÁTICA DE REENVIO
// ============================================================
function diasUteisAte(dataAlvo) {
    if (!dataAlvo) return null;
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const alvo = new Date(dataAlvo); alvo.setHours(0, 0, 0, 0);
    if (isNaN(alvo.getTime())) return null;

    const diffMs = alvo - hoje;
    const diffDias = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    let uteis = 0;
    const cursor = new Date(hoje);
    for (let i = 0; i < Math.abs(diffDias); i++) {
        cursor.setDate(cursor.getDate() + (diffDias > 0 ? 1 : -1));
        const dow = cursor.getDay();
        if (dow !== 0 && dow !== 6) uteis += (diffDias > 0 ? 1 : -1);
    }
    return { corridos: diffDias, uteis };
}

function parseDataBR(str) {
    if (!str) return null;
    const s = String(str).trim();

    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return new Date(iso[1], iso[2] - 1, iso[3]);

    const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (br) return new Date(br[3], br[2] - 1, br[1]);

    const meses = {
        'janeiro': 0, 'fevereiro': 1, 'março': 2, 'marco': 2, 'abril': 3,
        'maio': 4, 'junho': 5, 'julho': 6, 'agosto': 7, 'setembro': 8,
        'outubro': 9, 'novembro': 10, 'dezembro': 11
    };
    const m1 = s.match(/(\d{1,2})\s+de\s+([a-zç]+)\s+de\s+(\d{4})/i);
    if (m1) {
        const mes = meses[m1[2].toLowerCase()];
        if (mes !== undefined) return new Date(m1[3], mes, m1[1]);
    }
    const m2 = s.match(/(\d{1,2})\s+([a-zç]+),?\s*(\d{4})/i);
    if (m2) {
        const mes = meses[m2[2].toLowerCase()];
        if (mes !== undefined) return new Date(m2[3], mes, m2[1]);
    }
    return null;
}

async function calcularAcaoReenvio(idCliente) {
    try {
        const { data: etapa } = await supabase
            .from('etapas_processo')
            .select('etapa_atual, dados_casv, dados_entrevista, data_formulario_enviado')
            .eq('cliente_id', idCliente)
            .maybeSingle();

        const { data: form } = await supabase
            .from('form_ds160')
            .select('created_at, updated_at, tentativas_reagendamento')
            .eq('cliente_id', idCliente)
            .maybeSingle();

        const tentativas = form?.tentativas_reagendamento || 0;

        const etapaAtual = etapa?.etapa_atual || null;
        const dataCasv = parseDataBR(etapa?.dados_casv?.data);
        const dataEntrevista = parseDataBR(etapa?.dados_entrevista?.data);
        const dataForm = form?.created_at ? new Date(form.created_at) : null;

        // 🆕 Alerta de expiração: começa aos 6 meses
        let alertaExpiracao = null;
        if (dataForm) {
            const mesesDesdeForm = (Date.now() - dataForm.getTime()) / (1000 * 60 * 60 * 24 * 30.4);
            if (mesesDesdeForm >= 12) {
                alertaExpiracao = {
                    nivel: 'critico',
                    meses: Math.floor(mesesDesdeForm),
                    mensagem: `⚠️ CRÍTICO: DS-160 com ${Math.floor(mesesDesdeForm)} meses. Prazo de 12 meses EXPIRADO — refazer OBRIGATÓRIO.`
                };
            } else if (mesesDesdeForm >= 6) {
                alertaExpiracao = {
                    nivel: 'atencao',
                    meses: Math.floor(mesesDesdeForm),
                    mensagem: `⏰ ATENÇÃO: DS-160 com ${Math.floor(mesesDesdeForm)} meses. Faltam ${12 - Math.floor(mesesDesdeForm)} meses para expirar o prazo de reagendamento.`
                };
            }
        }

        // 🆕 LIMITE DE 3 TENTATIVAS (mais restritivo — vem antes de tudo)
        if (tentativas >= 3) {
            return {
                acao: 'BLOQUEAR',
                titulo: 'Limite de 3 alterações atingido',
                motivo: `Cliente já tentou ${tentativas} de 3 alterações permitidas. Necessário novo agendamento com nova taxa consular.`,
                cor: 'vermelho',
                contexto: { tentativas, limite: 3, alerta_expiracao: alertaExpiracao }
            };
        }

        // Etapa terminal → encerrado
        if (['visto_aprovado', 'visto_recusado', 'passaporte_retornado', 'entrevista_realizada'].includes(etapaAtual)) {
            return {
                acao: 'ENCERRADO',
                titulo: 'Processo consolidado',
                motivo: `Etapa atual: ${etapaAtual}. Não é possível fazer alterações após entrevista realizada.`,
                cor: 'cinza',
                contexto: { etapa_atual: etapaAtual, alerta_expiracao: alertaExpiracao }
            };
        }

        // CASV no futuro
        if (dataCasv) {
            const info = diasUteisAte(dataCasv);
            if (info && info.corridos > 0) {
                if (info.corridos >= 5) {
                    return {
                        acao: 'PERMITIR',
                        titulo: 'Permitir novo DS-160',
                        motivo: `Faltam ${info.corridos} dias (${info.uteis} úteis) para o CASV. Tempo suficiente para refazer o DS-160 e atualizar o AA number.`,
                        cor: 'verde',
                        contexto: {
                            data_casv: etapa.dados_casv?.data,
                            dias_ate_casv: info.corridos,
                            dias_uteis_ate_casv: info.uteis,
                            tentativas,
                            alerta_expiracao: alertaExpiracao
                        }
                    };
                } else {
                    return {
                        acao: 'BLOQUEAR',
                        titulo: 'Não permitir alteração',
                        motivo: `Faltam apenas ${info.corridos} dias (${info.uteis} úteis) para o CASV. Abaixo do limite mínimo de 5 dias — não há tempo hábil.`,
                        cor: 'vermelho',
                        contexto: {
                            data_casv: etapa.dados_casv?.data,
                            dias_ate_casv: info.corridos,
                            dias_uteis_ate_casv: info.uteis,
                            tentativas,
                            alerta_expiracao: alertaExpiracao
                        }
                    };
                }
            }
        }

        // CASV passou, entrevista futura
        if (dataCasv && dataEntrevista) {
            const infoEntrevista = diasUteisAte(dataEntrevista);
            if (infoEntrevista && infoEntrevista.corridos > 0) {
                return {
                    acao: 'AGUARDAR_48H',
                    titulo: 'Aguardar 48h após CASV',
                    motivo: `CASV já passou. Entrevista em ${infoEntrevista.corridos} dias. Alterações só após 48h do CASV.`,
                    cor: 'amarelo',
                    contexto: {
                        data_casv: etapa.dados_casv?.data,
                        data_entrevista: etapa.dados_entrevista?.data,
                        dias_ate_entrevista: infoEntrevista.corridos,
                        tentativas,
                        alerta_expiracao: alertaExpiracao
                    }
                };
            }
        }

        // Tudo passou → reagendar
        if (dataEntrevista && diasUteisAte(dataEntrevista)?.corridos <= 0) {
            return {
                acao: 'REAGENDAR',
                titulo: 'Reagendar CASV e Entrevista',
                motivo: `Entrevista já passou. Novo DS-160 + reagendamento obrigatório.`,
                cor: 'amarelo',
                contexto: {
                    data_entrevista: etapa.dados_entrevista?.data,
                    tentativas,
                    alerta_expiracao: alertaExpiracao
                }
            };
        }

        // Sem agendamento
        return {
            acao: 'PERMITIR',
            titulo: 'Permitir novo DS-160',
            motivo: `Sem agendamento ativo no momento. Cliente pode refazer o DS-160 livremente.`,
            cor: 'verde',
            contexto: { tentativas, alerta_expiracao: alertaExpiracao }
        };

    } catch (error) {
        console.error('❌ Erro em calcularAcaoReenvio:', error);
        return {
            acao: 'ERRO',
            titulo: 'Erro na análise',
            motivo: 'Não foi possível calcular automaticamente.',
            cor: 'cinza',
            contexto: {}
        };
    }
}


// ============================================================
// FASE 3 — ALTERAÇÃO PONTUAL DE CAMPO DO DS-160
// ============================================================

// Campos editáveis (só os críticos)
const CAMPOS_EDITAVEIS = {
    // ─── CONSULADO ───
    'consulado':        { label: 'Consulado', tipo: 'text', sensivel: true, categoria: '🏛️ Consulado' },
    // ─── DADOS PESSOAIS ───
    'full_name':        { label: 'Nome Completo', tipo: 'text', sensivel: true, categoria: '🧑 Dados Pessoais' },
    'other_surnames':   { label: 'Outros Sobrenomes', tipo: 'text', sensivel: false, categoria: '🧑 Dados Pessoais' },
    'dob':              { label: 'Data de Nascimento', tipo: 'date', sensivel: true, categoria: '🧑 Dados Pessoais' },
    'cpf':              { label: 'CPF', tipo: 'text', sensivel: false, categoria: '🧑 Dados Pessoais' },
    'email':            { label: 'E-mail', tipo: 'email', sensivel: false, categoria: '🧑 Dados Pessoais' },
    'phone':            { label: 'Telefone Principal', tipo: 'tel', sensivel: false, categoria: '🧑 Dados Pessoais' },
    'marital_status':   { label: 'Estado Civil', tipo: 'text', sensivel: false, categoria: '🧑 Dados Pessoais' },
    'birth_city':       { label: 'Cidade de Nascimento', tipo: 'text', sensivel: false, categoria: '🧑 Dados Pessoais' },
    'birth_state':      { label: 'Estado de Nascimento', tipo: 'text', sensivel: false, categoria: '🧑 Dados Pessoais' },
    'birth_country':    { label: 'País de Nascimento', tipo: 'text', sensivel: false, categoria: '🧑 Dados Pessoais' },
    'other_nat_country':{ label: 'Outra Nacionalidade', tipo: 'text', sensivel: false, categoria: '🧑 Dados Pessoais' },
    'ssn':              { label: 'SSN (Seguro Social EUA)', tipo: 'text', sensivel: true, categoria: '🧑 Dados Pessoais' },
    'tax_id':           { label: 'Tax ID (ITIN)', tipo: 'text', sensivel: true, categoria: '🧑 Dados Pessoais' },

    // ─── ENDEREÇO E CONTATO ───
    'address':          { label: 'Endereço Residencial', tipo: 'text', sensivel: false, categoria: '📍 Endereço' },
    'city':             { label: 'Cidade', tipo: 'text', sensivel: false, categoria: '📍 Endereço' },
    'state':            { label: 'Estado/Província', tipo: 'text', sensivel: false, categoria: '📍 Endereço' },
    'zip':              { label: 'CEP', tipo: 'text', sensivel: false, categoria: '📍 Endereço' },
    'country':          { label: 'País', tipo: 'text', sensivel: false, categoria: '📍 Endereço' },
    'phone_secondary':  { label: 'Telefone Secundário', tipo: 'tel', sensivel: false, categoria: '📍 Endereço' },
    'phone_work':       { label: 'Telefone do Trabalho', tipo: 'tel', sensivel: false, categoria: '📍 Endereço' },

    // ─── PASSAPORTE ───
    'passport_number':  { label: 'Número do Passaporte', tipo: 'text', sensivel: true, categoria: '🛂 Passaporte' },
    'passport_issue':   { label: 'Data de Emissão', tipo: 'date', sensivel: false, categoria: '🛂 Passaporte' },
    'passport_expiry':  { label: 'Data de Validade', tipo: 'date', sensivel: false, categoria: '🛂 Passaporte' },
    'passport_city':    { label: 'Cidade de Emissão', tipo: 'text', sensivel: false, categoria: '🛂 Passaporte' },
    'passport_state':   { label: 'Estado de Emissão', tipo: 'text', sensivel: false, categoria: '🛂 Passaporte' },
    'passport_country': { label: 'País do Passaporte', tipo: 'text', sensivel: false, categoria: '🛂 Passaporte' },

    // ─── TRABALHO ───
    'radio-occupation': { label: 'Ocupação Principal', tipo: 'text', sensivel: false, categoria: '💼 Trabalho' },
    'employer_name':    { label: 'Empregador/Instituição', tipo: 'text', sensivel: false, categoria: '💼 Trabalho' },
    'employer_address': { label: 'Endereço do Empregador', tipo: 'text', sensivel: false, categoria: '💼 Trabalho' },
    'employer_city':    { label: 'Cidade do Empregador', tipo: 'text', sensivel: false, categoria: '💼 Trabalho' },
    'employer_state':   { label: 'Estado do Empregador', tipo: 'text', sensivel: false, categoria: '💼 Trabalho' },
    'employer_zip':     { label: 'CEP do Empregador', tipo: 'text', sensivel: false, categoria: '💼 Trabalho' },
    'employer_country': { label: 'País do Empregador', tipo: 'text', sensivel: false, categoria: '💼 Trabalho' },
    'employer_phone':   { label: 'Telefone do Empregador', tipo: 'tel', sensivel: false, categoria: '💼 Trabalho' },
    'employer_start':   { label: 'Data de Início no Emprego', tipo: 'date', sensivel: false, categoria: '💼 Trabalho' },
    'employer_income':  { label: 'Renda Mensal (R$)', tipo: 'text', sensivel: false, categoria: '💼 Trabalho' },
    'employer_duties':  { label: 'Descrição das Funções', tipo: 'text', sensivel: false, categoria: '💼 Trabalho' },

    // ─── VIAGEM ───
    'travel_purpose':   { label: 'Propósito da Viagem', tipo: 'text', sensivel: true, categoria: '✈️ Viagem' },
    'arrival_date':     { label: 'Data de Chegada nos EUA', tipo: 'date', sensivel: false, categoria: '✈️ Viagem' },
    'places_to_visit':  { label: 'Locais a Visitar', tipo: 'text', sensivel: false, categoria: '✈️ Viagem' },

    // ─── CONTATO NOS EUA ───
    'us_contact_name':         { label: 'Nome do Contato', tipo: 'text', sensivel: false, categoria: '🇺🇸 Contato EUA' },
    'us_contact_org':          { label: 'Organização', tipo: 'text', sensivel: false, categoria: '🇺🇸 Contato EUA' },
    'us_contact_relationship': { label: 'Relação com o Contato', tipo: 'text', sensivel: false, categoria: '🇺🇸 Contato EUA' },
    'us_contact_address':      { label: 'Endereço nos EUA', tipo: 'text', sensivel: false, categoria: '🇺🇸 Contato EUA' },
    'us_contact_phone':        { label: 'Telefone nos EUA', tipo: 'tel', sensivel: false, categoria: '🇺🇸 Contato EUA' },
    'us_contact_email':        { label: 'Email nos EUA', tipo: 'email', sensivel: false, categoria: '🇺🇸 Contato EUA' },

    // ─── FAMÍLIA ───
    'father_name':       { label: 'Nome do Pai', tipo: 'text', sensivel: false, categoria: '👨‍👩‍👧 Família' },
    'father_dob':        { label: 'Data de Nascimento do Pai', tipo: 'date', sensivel: false, categoria: '👨‍👩‍👧 Família' },
    'mother_name':       { label: 'Nome da Mãe', tipo: 'text', sensivel: false, categoria: '👨‍👩‍👧 Família' },
    'mother_dob':        { label: 'Data de Nascimento da Mãe', tipo: 'date', sensivel: false, categoria: '👨‍👩‍👧 Família' },
    'spouse_name':       { label: 'Nome do Cônjuge', tipo: 'text', sensivel: false, categoria: '👨‍👩‍👧 Família' },
    'spouse_dob':        { label: 'Data de Nascimento do Cônjuge', tipo: 'date', sensivel: false, categoria: '👨‍👩‍👧 Família' },
    'spouse_nationality':{ label: 'Nacionalidade do Cônjuge', tipo: 'text', sensivel: false, categoria: '👨‍👩‍👧 Família' }

};

// Campos que geram alerta de complexidade
function detectarComplexidade(campo) {
    if (campo === 'consulado') return 'consulado';
    if (campo === 'full_name') return 'nome';
    if (campo === 'other_surnames') return 'nome';
    if (campo === 'dob') return 'dob';
    if (campo === 'passport_number') return 'passaporte';
    if (campo === 'passport_expiry') return 'passaporte';
    if (campo === 'ssn') return 'documento';
    if (campo === 'tax_id') return 'documento';
    if (campo === 'travel_purpose') return 'viagem';
    return null;
}

function mensagemAlerta(complexidade) {
    const alertas = {
        'consulado': '⚠️ Mudança de consulado pode exigir reagendamento completo. Avaliar antes de aprovar.',
        'nome': '⚠️ Mudança de nome pode exigir retificação junto ao consulado. Avaliar com cuidado.',
        'dob': '⚠️ Mudança de data de nascimento é sensível. Confirmar com o cliente antes.',
        'passaporte': '⚠️ Mudança de passaporte pode exigir atualização no sistema do consulado (AIS).',
        'documento': '⚠️ Alteração de documento fiscal/social. Confirmar dados com o cliente.',
        'viagem': '⚠️ Mudança de propósito da viagem pode impactar o tipo de visto. Avaliar.'
    };
    return alertas[complexidade] || null;
}

// Notificação pra equipe
async function notificarSolicitacaoAlteracao(cliente, campo, valorAntigo, valorNovo, motivo, complexidade) {
    const dataHora = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const labelCampo = CAMPOS_EDITAVEIS[campo]?.label || campo;
    const alerta = mensagemAlerta(complexidade);

    // Email
    try {
        const emailEquipe = process.env.EMAIL_DESTINO_EQUIPE || 'contato@getvisa.com.br';
        await resend.emails.send({
            from: 'GetVisa <contato@getvisa.com.br>',
            to: emailEquipe,
            subject: `✏️ Solicitação de alteração - ${cliente.nome} (${labelCampo})`,
            html: `
                <h2 style="color:#003366;">✏️ Cliente solicitou alteração de campo</h2>
                ${alerta ? `<p style="background:#fff3cd;padding:12px;border-left:4px solid #ffc107;">${alerta}</p>` : ''}
                <h3>Dados:</h3>
                <ul>
                    <li><strong>Cliente:</strong> ${cliente.nome}</li>
                    <li><strong>Telefone:</strong> ${cliente.telefone}</li>
                    <li><strong>Campo:</strong> ${labelCampo}</li>
                    <li><strong>De:</strong> ${valorAntigo || '(vazio)'}</li>
                    <li><strong>Para:</strong> ${valorNovo}</li>
                    <li><strong>Motivo:</strong> ${motivo || '(não informado)'}</li>
                    <li><strong>Data:</strong> ${dataHora}</li>
                </ul>
                <p>🗂️ <a href="https://app.getvisa.com.br/painel-solicitacoes">Analisar no painel</a></p>
            `
        });
    } catch (e) { console.error('Erro email solicitação:', e); }

    // WhatsApp equipe
    try {
        const zapEquipe = process.env.WHATSAPP_EQUIPE || process.env.ADMIN_PHONE || '5521974601812';
        const msg = `✏️ *SOLICITAÇÃO DE ALTERAÇÃO*\n\n` +
            `👤 ${cliente.nome}\n` +
            `📱 ${cliente.telefone}\n\n` +
            `*Campo:* ${labelCampo}\n` +
            `*De:* ${valorAntigo || '(vazio)'}\n` +
            `*Para:* ${valorNovo}\n` +
            `*Motivo:* ${motivo || '(não informado)'}\n\n` +
            `${alerta || ''}\n\n` +
            `Analisar: https://app.getvisa.com.br/painel-solicitacoes`;
        await enviarWhatsApp(zapEquipe, msg);
    } catch (e) { console.error('Erro WhatsApp solicitação:', e); }
}

async function notificarSolicitacaoAlteracaoLote(cliente, alteracoes) {
    const nome = cliente?.nome || 'Cliente';
    const telefone = cliente?.telefone || 'não informado';
    const linhas = alteracoes.map(a => {
        const label = CAMPOS_EDITAVEIS[a.campo]?.label || a.campo;
        return `• ${label}: ${a.valor_antigo || '(vazio)'} → ${a.valor_novo}`;
    }).join('\n');
    const motivo = alteracoes[0]?.motivo || '(não informado)';
    const alertas = [...new Set(alteracoes.map(a => mensagemAlerta(a.alerta_complexidade)).filter(Boolean))];
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const emailEquipe = process.env.EMAIL_DESTINO_EQUIPE || 'contato@getvisa.com.br';
    try {
        await resend.emails.send({
            from: 'GetVisa <contato@getvisa.com.br>', to: emailEquipe,
            subject: `✏️ Solicitação DS-160 - ${nome} (${alteracoes.length} campo(s))`,
            html: `<h2>Solicitação de alteração do DS-160</h2><p><strong>Cliente:</strong> ${escapeHtml(nome)}<br><strong>Telefone:</strong> ${escapeHtml(telefone)}</p><ul>${alteracoes.map(a => `<li><strong>${escapeHtml(CAMPOS_EDITAVEIS[a.campo]?.label || a.campo)}:</strong> ${escapeHtml(a.valor_antigo || '(vazio)')} → ${escapeHtml(a.valor_novo)}</li>`).join('')}</ul><p><strong>Motivo:</strong> ${escapeHtml(motivo)}</p>${alertas.map(a => `<p>${escapeHtml(a)}</p>`).join('')}<p><a href="https://app.getvisa.com.br/painel-solicitacoes">Analisar no painel</a></p>`
        });
    } catch (e) { console.error('Erro no email da solicitação DS-160:', e); }
    try {
        const zapEquipe = process.env.WHATSAPP_EQUIPE || process.env.ADMIN_PHONE || '5521974601812';
        const msg = `✏️ *SOLICITAÇÃO DS-160 (${alteracoes.length} campo(s))*\n\n👤 ${nome}\n📱 ${telefone}\n\n${linhas}\n\n*Motivo:* ${motivo}\n\n${alertas.join('\n')}\n\nAnalisar: https://app.getvisa.com.br/painel-solicitacoes`;
        await enviarWhatsApp(zapEquipe, msg);
    } catch (e) { console.error('Erro WhatsApp da solicitação DS-160:', e); }
}

// Endpoint 1 — Cliente solicita alteração
app.post('/api/portal/solicitar-alteracao-campo', async (req, res) => {
    try {
        const authHeader = req.headers['authorization'] || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;
        if (!token) return res.status(401).json({ success: false, message: 'Token não fornecido' });
        const { data: acesso, error: acessoError } = await supabase.from('portal_acessos')
            .select('id, id_cliente, telefone, expira_em, ativo').eq('token', token).eq('ativo', true).maybeSingle();
        if (acessoError) throw acessoError;
        if (!acesso) return res.status(401).json({ success: false, message: 'Sessão inválida' });
        if (new Date(acesso.expira_em) < new Date()) {
            await supabase.from('portal_acessos').update({ ativo: false }).eq('id', acesso.id);
            return res.status(401).json({ success: false, message: 'Sessão expirada' });
        }
        if (req.body?.confirmou_avisos !== true) {
            return res.status(400).json({ success: false, message: 'É necessário confirmar a leitura dos avisos.' });
        }
        const motivo = String(req.body?.motivo || '').trim();
        if (!motivo || motivo.length > 2000) return res.status(400).json({ success: false, message: 'Informe o motivo da alteração (até 2.000 caracteres).' });
        const alteracoesRecebidas = Array.isArray(req.body?.alteracoes)
            ? req.body.alteracoes
            : (req.body?.campo ? [{ campo: req.body.campo, valor_novo: req.body.valor_novo }] : []);
        if (!alteracoesRecebidas.length || alteracoesRecebidas.length > 30) {
            return res.status(400).json({ success: false, message: 'Selecione de 1 a 30 campos para solicitar análise.' });
        }
        const alteracoes = alteracoesRecebidas.map(a => ({
            campo: String(a?.campo || '').trim(),
            valor_novo: String(a?.valor_novo ?? '').trim()
        }));
        const camposUnicos = new Set(alteracoes.map(a => a.campo));
        if (camposUnicos.size !== alteracoes.length) return res.status(400).json({ success: false, message: 'Cada campo pode aparecer apenas uma vez na solicitação.' });
        for (const item of alteracoes) {
            if (!CAMPOS_EDITAVEIS[item.campo]) return res.status(400).json({ success: false, message: 'Há um campo não editável na solicitação.' });
            if (!item.valor_novo || item.valor_novo.length > 2000) return res.status(400).json({ success: false, message: 'Preencha um novo valor válido para cada campo (até 2.000 caracteres).' });
        }

        // Recarrega agendamento e histórico no servidor: não confia no estado da tela.
        let { data: etapa, error: etapaError } = await supabase.from('etapas_processo').select('*')
            .eq('id_cliente', acesso.id_cliente).order('updated_at', { ascending: false }).order('created_at', { ascending: false }).limit(1).maybeSingle();
        if (etapaError) throw etapaError;
        if (!etapa) {
            const fallbackClienteId = await supabase.from('etapas_processo').select('*')
                .eq('cliente_id', acesso.id_cliente)
                .order('updated_at', { ascending: false })
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (fallbackClienteId.error) throw fallbackClienteId.error;
            etapa = fallbackClienteId.data;
        }
        if (!etapa && acesso.telefone) {
            const fallback = await supabase.from('etapas_processo').select('*').eq('cliente_telefone', acesso.telefone)
                .order('updated_at', { ascending: false }).order('created_at', { ascending: false }).limit(1).maybeSingle();
            if (fallback.error) throw fallback.error;
            etapa = fallback.data;
        }
        const { data: cliente, error: clienteError } = await supabase.from('clientes').select('id, nome, telefone, email, status').eq('id', acesso.id_cliente).maybeSingle();
        if (clienteError) throw clienteError;
        if (!cliente) return res.status(404).json({ success: false, message: 'Cadastro do cliente não encontrado.' });
        const mapaStatus = {
            agendado_casv: 'agendamento_realizado', agendamento_realizado: 'agendamento_realizado',
            agendado_entrevista: 'agendamento_realizado', treinamento_agendado: 'treinamento_agendado',
            treinamento_realizado: 'treinamento_realizado', entrevista_realizada: 'entrevista_realizada',
            visto_aprovado: 'visto_aprovado', visto_recusado: 'visto_recusado', passaporte_retornado: 'passaporte_retornado'
        };
        const ordemEtapasDs160 = [
            'formulario_enviado', 'analise_correcoes', 'abertura_processo', 'boleto_emitido',
            'boleto_pago', 'agendamento_realizado', 'treinamento_agendado', 'treinamento_realizado',
            'entrevista_realizada', 'visto_aprovado', 'passaporte_retornado'
        ];
        const terminaisDs160 = new Set(['entrevista_realizada', 'visto_aprovado', 'visto_recusado', 'passaporte_retornado']);
        const normalizarEtapaDs160 = valor => mapaStatus[valor] || valor || null;
        const candidatasEtapaDs160 = [
            normalizarEtapaDs160(etapa?.etapa_atual),
            normalizarEtapaDs160(cliente.status)
        ].filter(Boolean);
        const etapaTerminalDs160 = candidatasEtapaDs160.find(valor => terminaisDs160.has(valor));
        const etapaAtual = etapaTerminalDs160 || candidatasEtapaDs160.reduce((melhor, atual) => {
            const indiceAtual = ordemEtapasDs160.indexOf(atual);
            const indiceMelhor = ordemEtapasDs160.indexOf(melhor);
            return indiceAtual > indiceMelhor ? atual : melhor;
        }, 'formulario_enviado');
        const elegibilidade = await avaliarElegibilidadeDs160(acesso.id_cliente, etapa, etapaAtual);
        if (!elegibilidade.permitir_solicitacao) {
            return res.status(409).json({
                success: false,
                requires_contact: true,
                elegibilidade_ds160: elegibilidade,
                message: elegibilidade.motivo
            });
        }

        const { data: pendentes, error: pendentesError } = await supabase.from('solicitacoes_alteracao_campo')
            .select('campo').eq('id_cliente', acesso.id_cliente).eq('status', 'pendente').in('campo', alteracoes.map(a => a.campo));
        if (pendentesError) throw pendentesError;
        if (pendentes?.length) {
            return res.status(409).json({ success: false, message: `Já existe solicitação pendente para: ${pendentes.map(p => CAMPOS_EDITAVEIS[p.campo]?.label || p.campo).join(', ')}.` });
        }

        const { data: form, error: formError } = await supabase.from('form_ds160').select('dados_formulario')
            .eq('id_cliente', acesso.id_cliente).maybeSingle();
        if (formError) throw formError;
        if (!form || !form.dados_formulario) {
            return res.status(409).json({ success: false, requires_contact: true, message: 'Não foi possível confirmar os dados do DS-160. Fale com a equipe.' });
        }
        const registros = alteracoes.map(item => {
            const valorAntigo = form.dados_formulario[item.campo];
            return {
                id_cliente: acesso.id_cliente,
                campo: item.campo,
                valor_antigo: valorAntigo == null ? '' : String(Array.isArray(valorAntigo) ? valorAntigo.join(', ') : valorAntigo),
                valor_novo: item.valor_novo,
                motivo,
                alerta_complexidade: detectarComplexidade(item.campo)
            };
        });
        const { data: solicitacoes, error: insertError } = await supabase.from('solicitacoes_alteracao_campo')
            .insert(registros).select();
        if (insertError) {
            console.error('Erro ao salvar solicitação DS-160:', insertError);
            return res.status(500).json({ success: false, message: 'Não foi possível salvar a solicitação.' });
        }
        notificarSolicitacaoAlteracaoLote(cliente, registros).catch(console.error);
        return res.json({
            success: true,
            message: `Solicitação enviada para análise da equipe (${solicitacoes.length} campo(s)). Nada será alterado automaticamente.`,
            solicitacoes: (solicitacoes || []).map(s => ({ id: s.id, campo: s.campo, status: s.status }))
        });
    } catch (error) {
        console.error('Erro em /solicitar-alteracao-campo:', error);
        return res.status(500).json({ success: false, message: 'Erro interno ao validar ou registrar a solicitação.' });
    }
});

// Endpoint 2 — Cliente vê suas solicitações
app.get('/api/portal/minhas-solicitacoes', async (req, res) => {
    try {
        const authHeader = req.headers['authorization'] || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;
        if (!token) return res.status(401).json({ success: false, message: 'Token não fornecido' });

        const { data: acesso } = await supabase
            .from('portal_acessos')
            .select('id_cliente, expira_em, ativo')
            .eq('token', token)
            .eq('ativo', true)
            .maybeSingle();

        if (!acesso) return res.status(401).json({ success: false, message: 'Sessão inválida' });

        const { data: solicitacoes } = await supabase
            .from('solicitacoes_alteracao_campo')
            .select('*')
            .eq('id_cliente', acesso.id_cliente)
            .order('created_at', { ascending: false });

        return res.json({
            success: true,
            solicitacoes: (solicitacoes || []).map(s => ({
                id: s.id,
                campo: s.campo,
                campo_label: CAMPOS_EDITAVEIS[s.campo]?.label || s.campo,
                valor_antigo: s.valor_antigo,
                valor_novo: s.valor_novo,
                motivo: s.motivo,
                status: s.status,
                observacao_especialista: s.observacao_especialista,
                created_at: s.created_at,
                tratado_em: s.tratado_em
            }))
        });
    } catch (error) {
        console.error('Erro em /minhas-solicitacoes:', error);
        return res.status(500).json({ success: false, message: 'Erro interno' });
    }
});


// ============================================================
// FASE 3 — ENDPOINTS ADMIN (solicitações de alteração)
// ============================================================

// Lista todas as solicitações (com dados do cliente)
app.get('/api/admin/solicitacoes-campo', auth.verificarAdmin, async (req, res) => {
    try {
        const statusFiltro = req.query.status || 'pendente';

        let query = supabase
            .from('solicitacoes_alteracao_campo')
            .select('*')
            .order('created_at', { ascending: false });

        if (statusFiltro !== 'todas') {
            query = query.eq('status', statusFiltro);
        }

        const { data, error } = await query;
        if (error) return res.status(500).json({ success: false, error: error.message });

        // Enriquece com dados do cliente
        const enriquecidos = await Promise.all(
            (data || []).map(async (s) => {
                const { data: cliente } = await supabase
                    .from('clientes')
                    .select('id, nome, telefone, email')
                    .eq('id', s.id_cliente)
                    .maybeSingle();
                let agendamentos = null;
                if (cliente?.telefone) {
                    const { data: etapa } = await supabase
                        .from('etapas_processo')
                        .select('dados_casv, dados_entrevista')
                        .eq('cliente_telefone', cliente.telefone)
                        .maybeSingle();
                    agendamentos = {
                        casv: etapa?.dados_casv || null,
                        entrevista: etapa?.dados_entrevista || null
                    };
                }

                return {
                    id: s.id,
                    campo: s.campo,
                    campo_label: CAMPOS_EDITAVEIS[s.campo]?.label || s.campo,
                    valor_antigo: s.valor_antigo,
                    valor_novo: s.valor_novo,
                    motivo: s.motivo,
                    status: s.status,
                    observacao_especialista: s.observacao_especialista,
                    alerta_complexidade: s.alerta_complexidade,
                    alerta_mensagem: mensagemAlerta(s.alerta_complexidade),
                    created_at: s.created_at,
                    tratado_em: s.tratado_em,
                    agendamentos,
                    cliente: cliente || null
                };
            })
        );

        res.json({ success: true, solicitacoes: enriquecidos, total: enriquecidos.length });
    } catch (error) {
        console.error('Erro em /admin/solicitacoes-campo:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Contador pro badge do dashboard
app.get('/api/admin/solicitacoes-campo/count', auth.verificarAdmin, async (req, res) => {
    try {
        const { count, error } = await supabase
            .from('solicitacoes_alteracao_campo')
            .select('*', { count: 'exact', head: true })
            .eq('status', 'pendente');

        if (error) return res.status(500).json({ success: false, error: error.message });
        res.json({ success: true, count: count || 0 });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Registrar a análise da equipe — não altera automaticamente o DS-160 nem o perfil de agendamento.
app.post('/api/admin/solicitacoes-campo/:id/aprovar', auth.verificarAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const observacao = String(req.body?.observacao || '').trim();
        if (!observacao) {
            return res.status(400).json({ success: false, message: 'Registre a orientação da equipe antes de concluir a análise.' });
        }

        const { data: sol, error: buscaError } = await supabase
            .from('solicitacoes_alteracao_campo')
            .select('*')
            .eq('id', id)
            .maybeSingle();
        if (buscaError) throw buscaError;
        if (!sol) return res.status(404).json({ success: false, message: 'Solicitação não encontrada.' });
        if (sol.status !== 'pendente') {
            return res.status(409).json({ success: false, message: 'Solicitação já foi analisada.' });
        }

        const { data: atualizado, error: updateError } = await supabase
            .from('solicitacoes_alteracao_campo')
            .update({
                status: 'aprovada',
                observacao_especialista: observacao,
                tratado_em: new Date().toISOString(),
                tratado_por: 'admin',
                updated_at: new Date().toISOString()
            })
            .eq('id', id)
            .eq('status', 'pendente')
            .select('id')
            .maybeSingle();
        if (updateError) throw updateError;
        if (!atualizado) return res.status(409).json({ success: false, message: 'Solicitação já foi analisada.' });

        const { data: cliente } = await supabase
            .from('clientes')
            .select('nome, telefone, email')
            .eq('id', sol.id_cliente)
            .maybeSingle();
        const nome = cliente?.nome?.split(' ')[0] || 'Cliente';
        const labelCampo = CAMPOS_EDITAVEIS[sol.campo]?.label || sol.campo;
        const htmlEscape = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[ch]));

        const msgWhats = `📋 *Análise da sua solicitação*\n\nOlá ${nome}! A equipe analisou seu pedido sobre *${labelCampo}*.\n\n*Orientação da equipe:* ${observacao}\n\nEsta análise não altera automaticamente o DS-160 nem o perfil de agendamento. Siga a orientação recebida antes de fazer qualquer mudança.`;
        if (cliente?.telefone) {
            try { await enviarWhatsApp(cliente.telefone, msgWhats); }
            catch (e) { console.error('Erro ao notificar cliente por WhatsApp:', e); }
        }
        if (cliente?.email) {
            try {
                await resend.emails.send({
                    from: 'GetVisa <contato@getvisa.com.br>',
                    to: cliente.email,
                    subject: `Análise da solicitação - ${labelCampo}`,
                    html: `<h2>Análise da sua solicitação</h2><p>Olá ${htmlEscape(nome)},</p><p>A equipe analisou seu pedido sobre <strong>${htmlEscape(labelCampo)}</strong>.</p><p><strong>Orientação da equipe:</strong><br>${htmlEscape(observacao).replace(/\n/g, '<br>')}</p><p>A análise não altera automaticamente o DS-160 nem o perfil de agendamento. Siga a orientação recebida antes de fazer qualquer mudança.</p><p><a href="https://app.getvisa.com.br/meu-processo">Acessar o portal</a></p>`
                });
            } catch (e) { console.error('Erro ao notificar cliente por e-mail:', e); }
        }

        return res.json({ success: true, message: 'Análise registrada; o DS-160 não foi alterado automaticamente.' });
    } catch (error) {
        console.error('Erro ao registrar análise da solicitação:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível concluir a análise.' });
    }
});

// Rejeitar solicitação
app.post('/api/admin/solicitacoes-campo/:id/rejeitar', auth.verificarAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const { observacao } = req.body || {};

        if (!observacao || !observacao.trim()) {
            return res.status(400).json({ success: false, message: 'Motivo da rejeição é obrigatório' });
        }

        const { data: sol } = await supabase
            .from('solicitacoes_alteracao_campo')
            .select('*')
            .eq('id', id)
            .maybeSingle();

        if (!sol) return res.status(404).json({ success: false, message: 'Solicitação não encontrada' });
        if (sol.status !== 'pendente') {
            return res.status(400).json({ success: false, message: 'Solicitação já foi tratada' });
        }

        await supabase
            .from('solicitacoes_alteracao_campo')
            .update({
                status: 'rejeitada',
                observacao_especialista: observacao,
                tratado_em: new Date().toISOString(),
                tratado_por: 'admin',
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        // Notifica cliente
        try {
            const { data: cliente } = await supabase
                .from('clientes')
                .select('nome, telefone')
                .eq('id', sol.id_cliente)
                .maybeSingle();

            const nome = cliente?.nome?.split(' ')[0] || 'Cliente';
            const labelCampo = CAMPOS_EDITAVEIS[sol.campo]?.label || sol.campo;

            const msgWhats = `📋 *Sobre sua solicitação*\n\nOlá ${nome}!\n\nAnalisamos seu pedido de alteração em *${labelCampo}* e no momento não foi possível aprovar.\n\n📌 *Motivo:* ${observacao}\n\n💬 Se tiver dúvidas, fale com um especialista:\n👉 https://wa.me/5521974601812`;
            await enviarWhatsApp(cliente?.telefone, msgWhats);
        } catch (e) { console.error('Erro WhatsApp rejeição:', e); }

        console.log(`❌ Solicitação ${id} rejeitada`);
        res.json({ success: true, message: 'Solicitação rejeitada e cliente notificado' });

    } catch (error) {
        console.error('Erro em /rejeitar:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================================
// WATCHDOG — MONITOR DE SAÚDE DO SISTEMA
// ============================================================

const WATCHDOG_ALERTA_PHONE = process.env.WATCHDOG_PHONE || '21985234917';
const WATCHDOG_FALHAS_CONSECUTIVAS = 3;

// Estado em memória (perde no restart, mas serve pro propósito)
const watchdogEstado = {
    health_falhas: 0,
    zapi_falhas: 0,
    ping_falhas: 0
};

// Registra evento no banco
async function registrarWatchdog(tipo, status, detalhes = {}) {
    try {
        await supabase.from('watchdog_logs').insert({
            tipo,
            status,
            detalhes
        });
    } catch (e) {
        console.error('❌ Erro ao registrar watchdog:', e);
    }
}

// Alerta equipe (só quando atinge o limite)
async function alertarWatchdog(mensagem, tipo) {
    try {
        const msg = `🐕 *WATCHDOG — ALERTA*\n\n` +
            `⚠️ Tipo: ${tipo}\n` +
            `🕐 ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}\n\n` +
            `${mensagem}\n\n` +
            `🔧 *Ação:* verificar sistema em https://railway.app`;

        await enviarWhatsApp(WATCHDOG_ALERTA_PHONE, msg);
        console.log(`🚨 Watchdog alertou: ${tipo}`);

        await registrarWatchdog('alerta_enviado', 'ok', { tipo, mensagem });
    } catch (e) {
        console.error('❌ Erro ao enviar alerta watchdog:', e);
    }
}

// ---- CHECK 1: Health do próprio servidor + Supabase ----
async function watchdogHealth() {
    try {
        // Verifica se Supabase responde
        const { error } = await supabase.from('clientes').select('id').limit(1);

        if (error) {
            watchdogEstado.health_falhas++;
            await registrarWatchdog('health', 'falha', { erro: error.message, tentativa: watchdogEstado.health_falhas });

            if (watchdogEstado.health_falhas >= WATCHDOG_FALHAS_CONSECUTIVAS) {
                await alertarWatchdog(`Supabase não está respondendo.\n\nErro: ${error.message}`, 'health_supabase');
                watchdogEstado.health_falhas = 0;
            }
            return;
        }

        // Tudo OK
        if (watchdogEstado.health_falhas > 0) {
            console.log(`✅ Watchdog health: recuperado após ${watchdogEstado.health_falhas} falha(s)`);
        }
        watchdogEstado.health_falhas = 0;
        await registrarWatchdog('health', 'ok', {});
    } catch (error) {
        watchdogEstado.health_falhas++;
        await registrarWatchdog('health', 'falha', { erro: error.message, tentativa: watchdogEstado.health_falhas });
        console.error('❌ Watchdog health erro:', error);
    }
}

// ---- CHECK 2: Status da Z-API (leve, sem enviar msg) ----
async function watchdogZapi() {
    try {
        const instance = process.env.ZAPI_INSTANCE;
        const token = process.env.ZAPI_TOKEN;

        if (!instance || !token) {
            await registrarWatchdog('zapi', 'falha', { erro: 'ZAPI não configurada' });
            return;
        }

       
        // Chama endpoint de status da Z-API (exige Client-Token)
        const clientToken = process.env.ZAPI_CLIENT_TOKEN;
        const url = `https://api.z-api.io/instances/${instance}/token/${token}/status`;
        const headers = {};
        if (clientToken) headers['Client-Token'] = clientToken;

        const resp = await fetch(url, { method: 'GET', headers });

        if (!resp.ok) {
            watchdogEstado.zapi_falhas++;
            await registrarWatchdog('zapi', 'falha', { status: resp.status, tentativa: watchdogEstado.zapi_falhas });

            if (watchdogEstado.zapi_falhas >= WATCHDOG_FALHAS_CONSECUTIVAS) {
                await alertarWatchdog(`Z-API não responde ao status.\n\nHTTP: ${resp.status}`, 'zapi_status');
                watchdogEstado.zapi_falhas = 0;
            }
            return;
        }

        const data = await resp.json();

        // Verifica se está conectada
        const conectada = data.connected === true || data.status === 'connected';
        if (!conectada) {
            watchdogEstado.zapi_falhas++;
            await registrarWatchdog('zapi', 'falha', { resp: data, tentativa: watchdogEstado.zapi_falhas });

            if (watchdogEstado.zapi_falhas >= WATCHDOG_FALHAS_CONSECUTIVAS) {
                await alertarWatchdog(`Z-API está desconectada.\n\nStatus: ${JSON.stringify(data)}`, 'zapi_desconectada');
                watchdogEstado.zapi_falhas = 0;
            }
            return;
        }

        // Tudo OK
        if (watchdogEstado.zapi_falhas > 0) {
            console.log(`✅ Watchdog Z-API: recuperada após ${watchdogEstado.zapi_falhas} falha(s)`);
        }
        watchdogEstado.zapi_falhas = 0;
        await registrarWatchdog('zapi', 'ok', { connected: true });
    } catch (error) {
        watchdogEstado.zapi_falhas++;
        await registrarWatchdog('zapi', 'falha', { erro: error.message, tentativa: watchdogEstado.zapi_falhas });
        console.error('❌ Watchdog Z-API erro:', error);
    }
}

// ============================================================
// NOTIFICAÇÃO DE REENVIO DS-160 (feature nova)
// ============================================================
async function notificarReenvioDS160(clienteData, nomeValido, emailValido, cleanPhone, formData) {
    const dataHora = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

    // 1. Email urgente pra equipe
    try {
        const emailEquipe = process.env.EMAIL_DESTINO_EQUIPE || 'contato@getvisa.com.br';
        await resend.emails.send({
            from: 'GetVisa <contato@getvisa.com.br>',
            to: emailEquipe,
            subject: `🚨 REENVIO DS-160 - ${nomeValido} (${cleanPhone})`,
            html: `
                <h2 style="color:#c00;">🚨 Cliente tentou reenviar o DS-160</h2>
                <p style="background:#fff3cd;padding:12px;border-left:4px solid #c00;">
                    <strong>⚠️ AÇÃO NECESSÁRIA:</strong> Entre em contato com o cliente imediatamente.
                    Alterações após envio do DS-160 precisam ser feitas por um especialista.
                </p>
                <h3>Dados do cliente:</h3>
                <ul>
                    <li><strong>Nome:</strong> ${nomeValido}</li>
                    <li><strong>Telefone:</strong> ${cleanPhone}</li>
                    <li><strong>Email:</strong> ${emailValido}</li>
                    <li><strong>ID cliente:</strong> ${clienteData.id}</li>
                </ul>
                <h3>Tentativa de reenvio:</h3>
                <ul>
                    <li><strong>Data/hora:</strong> ${dataHora}</li>
                </ul>
                <hr>
                <p>📌 Os dados completos da tentativa estão salvos na tabela <code>form_ds160_reenvios</code>.</p>
                <p>🗂️ <a href="https://app.getvisa.com.br/painel">Acessar painel</a></p>
            `
        });
        console.log('✅ Email de reenvio enviado para equipe');
    } catch (e) {
        console.error('❌ Erro ao enviar email de reenvio:', e);
    }

    // 2. WhatsApp pra equipe
    try {
        const zapEquipe = process.env.WHATSAPP_EQUIPE || process.env.ADMIN_PHONE || '5521974601812';
        const msg = `🚨 *REENVIO DS-160 DETECTADO*\n\n` +
            `👤 *Cliente:* ${nomeValido}\n` +
            `📱 *Telefone:* ${cleanPhone}\n` +
            `📧 *Email:* ${emailValido}\n` +
            `🕐 *Quando:* ${dataHora}\n\n` +
            `⚠️ *AÇÃO:* Entrar em contato — cliente tentou alterar formulário já enviado.\n\n` +
            `📌 Dados salvos em form_ds160_reenvios`;
        await enviarWhatsApp(zapEquipe, msg);
        console.log('✅ WhatsApp de reenvio enviado para equipe');
    } catch (e) {
        console.error('❌ Erro ao enviar WhatsApp de reenvio:', e);
    }
}

app.post('/api/submit-ds160', async (req, res) => {
    console.log('🔔 Rota /api/submit-ds160 chamada!');
    try {
        const formData = req.body;
        console.log('🔍 DEBUG req.body:');
    console.log('  typeof req.body:', typeof req.body);
    console.log('  other_employer_name[]:', req.body['other_employer_name[]'], '| tipo:', Array.isArray(req.body['other_employer_name[]']) ? 'array' : typeof req.body['other_employer_name[]']);
    console.log('  prev_employer_name[]:', req.body['prev_employer_name[]'], '| tipo:', Array.isArray(req.body['prev_employer_name[]']) ? 'array' : typeof req.body['prev_employer_name[]']);
    console.log('  edu_institution[]:', req.body['edu_institution[]'], '| tipo:', Array.isArray(req.body['edu_institution[]']) ? 'array' : typeof req.body['edu_institution[]']);
    console.log('  todas as chaves:', Object.keys(req.body).length);
        const { full_name, email, telefone, consulado, cpf } = extractFormFields(formData);
        let nomeValido = full_name || formData.nome_completo || formData.fullName || '';
        // 🆕 Extrai DOB do form (pra salvar no cliente)
        const dobForm = formData.dob || formData.date_of_birth || formData['dob'] || null;
        let emailValido = email || formData['email-1'] || '';
        let telefoneValido = telefone || formData['text-77'] || '';
        if (!nomeValido || !emailValido || !telefoneValido) {
            return res.status(400).json({ success: false, message: 'Nome, email e telefone são obrigatórios.' });
        }
        // Proponente sem telefone próprio (só modo familiar): (00) 0000-0000
        const digitosTel = String(telefoneValido).replace(/\D/g, '');
        const semTelefoneProprio = digitosTel.length > 0 && /^0+$/.test(digitosTel);
        let cleanPhone;
        if (semTelefoneProprio) {
            const modoReq = String(formData.modo || 'unico').trim().toLowerCase();
            if (modoReq !== 'familiar' || !formData.telefone_titular) {
                return res.status(400).json({ success: false, message: 'Telefone inválido. O telefone (00) 0000-0000 só é aceito no preenchimento familiar.' });
            }
            const telTitularReq = limparTelefone(formData.telefone_titular);
            const { data: titularReq } = telTitularReq
                ? await supabase.from('clientes').select('id').eq('telefone', telTitularReq).maybeSingle()
                : { data: null };
            if (!titularReq) {
                return res.status(400).json({ success: false, message: 'Titular não encontrado. Verifique o telefone do titular.' });
            }
            cleanPhone = telTitularReq; // confirmações vão para o titular
        } else {
            cleanPhone = limparTelefone(telefoneValido);
        }
        if (!cleanPhone) return res.status(400).json({ success: false, message: 'Número de telefone inválido.' });

        // Validação de ocupação/educação/emprego (segunda barreira, além do frontend)
        const campoVazio = (v) => v === undefined || v === null || String(v).trim() === '';
        const listaPreenchida = (v) => (Array.isArray(v) ? v : (v === undefined ? [] : [v])).some(x => !campoVazio(x));
        const errosObrig = [];
        const ocupacaoForm = formData['radio-occupation'];
        if (campoVazio(ocupacaoForm)) errosObrig.push('Ocupação atual');
        if (['Profissional', 'Estudante'].includes(ocupacaoForm) && campoVazio(formData.employer_name)) {
            errosObrig.push('Nome do empregador/instituição');
        }
        if (!['YES', 'NO'].includes(String(formData['radio-education'] || '').trim())) {
            errosObrig.push('Resposta sobre histórico acadêmico');
        }
        if (formData['radio-education'] === 'YES' && !listaPreenchida(formData['edu_institution[]'])) {
            errosObrig.push('Instituição de ensino');
        }
        if (formData['radio-prev-employment'] === 'YES' && !listaPreenchida(formData['prev_employer_name[]'])) {
            errosObrig.push('Emprego anterior');
        }
        if (errosObrig.length) {
            return res.status(400).json({ success: false, message: 'Campos obrigatórios ausentes: ' + errosObrig.join(', ') });
        }

        const BLOQUEAR_REENVIO = process.env.BLOCK_DS160_RESUBMIT === 'true';

        // ============================================================
        // 1. VERIFICA SE CLIENTE JÁ EXISTE (SEM upsert — só SELECT)
        // ============================================================
        // Dependente sem telefone próprio é sempre cadastro novo (não consulta duplicidade)
        let clienteExistente = null;
        if (!semTelefoneProprio) {
            const { data: clienteBusca } = await supabase
                .from('clientes')
                .select('id, telefone, tipo_contato')
                .eq('telefone', cleanPhone)
                .maybeSingle();
            clienteExistente = clienteBusca;
        }

        // ============================================================
        // 2. VERIFICA SE JÁ EXISTE FORMULÁRIO DS-160
        // ============================================================
        let formExistente = null;
        if (clienteExistente) {
            const { data } = await supabase
                .from('form_ds160')
               .select('id, cliente_id, tentativas_reagendamento')
                .eq('cliente_id', clienteExistente.id)
                .maybeSingle();
            formExistente = data;
        }

        // ============================================================
        // 3. BLOQUEIO DE REENVIO (feature flag BLOCK_DS160_RESUBMIT)
        //    ⚠️ Roda ANTES do upsert — NÃO sobrescreve nome/email/consulado
        // ============================================================
        // 🆕 Se cliente é contato_pessoal, ele não é reenvio, é 1º envio real
        const ehContatoPessoal = clienteExistente?.tipo_contato === 'contato_pessoal';

        if (formExistente && BLOQUEAR_REENVIO && !ehContatoPessoal) {
            console.log('🚨 REENVIO BLOQUEADO - cliente já possui form_ds160:', clienteExistente.id);

            // 🆕 3.0. Incrementa contador de tentativas
            const tentativasAtuais = formExistente.tentativas_reagendamento || 0;
            const novasTentativas = Math.min(tentativasAtuais + 1, 3);

            try {
                await supabase
                    .from('form_ds160')
                    .update({ tentativas_reagendamento: novasTentativas })
                    .eq('id', formExistente.id);
                console.log(`📊 Tentativas: ${tentativasAtuais} → ${novasTentativas}`);
            } catch (errCont) {
                console.error('❌ Erro ao incrementar contador:', errCont);
            }

            // 🆕 3.0.1. Se atingiu o limite de 3, bloqueia com mensagem específica
            if (novasTentativas >= 3) {
                try {
                    await notificarReenvioDS160(
                        { id: clienteExistente.id },
                        nomeValido, emailValido, cleanPhone, formData
                    );
                } catch (notifError) {
                    console.error('❌ Erro ao notificar equipe (limite):', notifError);
                }

                return res.status(200).json({
                    success: true,
                    requires_contact: true,
                    limite_atingido: true,
                    tentativas: novasTentativas,
                    message: 'Você atingiu o limite de 3 alterações no DS-160. É necessário fazer um novo agendamento com nova taxa consular. Entre em contato com um especialista.',
                    whatsapp: process.env.WHATSAPP_EQUIPE || '5521974601812'
                });
            }

            // 3.1. Registra tentativa em form_ds160_reenvios (histórico)
            try {
                const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim()
                        || req.socket?.remoteAddress
                        || 'desconhecido';
                const userAgent = req.headers['user-agent'] || 'desconhecido';

                const { error: reenvioError } = await supabase
                    .from('form_ds160_reenvios')
                    .insert({
                        id_cliente: clienteExistente.id,
                        dados_formulario: formData,
                        ip,
                        user_agent: userAgent
                    });

                if (reenvioError) {
                    console.error('❌ Erro ao registrar reenvio:', reenvioError);
                } else {
                    console.log('✅ Reenvio registrado em form_ds160_reenvios');
                }
            } catch (regError) {
                console.error('❌ Erro ao registrar tentativa de reenvio:', regError);
            }

            // 3.2. Atualiza APENAS data_contato (PRESERVA nome, email, consulado)
            try {
                await supabase.from('clientes')
                    .update({
                        data_contato: new Date().toISOString(),
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', clienteExistente.id);
                console.log('✅ data_contato atualizada (nome/email/consulado preservados)');
            } catch (updError) {
                console.error('❌ Erro ao atualizar data_contato:', updError);
            }

            // 3.3. Notifica equipe (email + WhatsApp)
            try {
                await notificarReenvioDS160(
                    { id: clienteExistente.id },
                    nomeValido, emailValido, cleanPhone, formData
                );
            } catch (notifError) {
                console.error('❌ Erro ao notificar equipe sobre reenvio:', notifError);
            }

            // 3.4. Retorna — NÃO faz upsert, NÃO toca em form_ds160
            return res.status(200).json({
                success: true,
                requires_contact: true,
                message: 'Você já possui um formulário DS-160 enviado. Para fazer qualquer alteração, entre em contato com um especialista.',
                whatsapp: process.env.WHATSAPP_EQUIPE || '5521974601812'
            });
        }

const ocupacao = String(formData['radio-occupation'] || '').trim();
        const ocupacoesValidas = new Set([
            'Profissional',
            'Estudante',
            'Aposentado',
            'Dona de Casa'
        ]);

        if (!ocupacoesValidas.has(ocupacao)) {
            return res.status(400).json({
                success: false,
                message: 'Selecione uma ocupação principal válida.'
            });
        }

        if (['Profissional', 'Estudante'].includes(ocupacao)) {
            const camposObrigatoriosTrabalho = [
                'employer_name',
                'employer_address',
                'employer_city',
                'employer_state',
                'employer_zip',
                'employer_country',
                'employer_phone',
                'employer_start',
                'employer_income',
                'employer_duties'
            ];

            const camposAusentes = camposObrigatoriosTrabalho.filter(function(campo) {
                return !String(formData[campo] || '').trim();
            });

            if (camposAusentes.length > 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Preencha todos os campos obrigatórios de trabalho ou estudo.',
                    campos_ausentes: camposAusentes
                });
            }
        }

                const gruposRepetiveis = [
            {
                ativo: formData['radio-other-occupations'] === 'one',
                campos: [
                    'other_employer_name[]',
                    'other_employer_address[]',
                    'other_employer_city[]',
                    'other_employer_state[]',
                    'other_employer_zip[]',
                    'other_employer_phone[]',
                    'other_employer_start[]',
                    'other_employer_income[]',
                    'other_employer_duties[]'
                ]
            },
            {
                ativo: formData['radio-prev-employment'] === 'YES',
                campos: [
                    'prev_employer_name[]',
                    'prev_employer_address[]',
                    'prev_employer_city[]',
                    'prev_employer_state[]',
                    'prev_employer_zip[]',
                    'prev_employer_phone[]',
                    'prev_employer_job[]',
                    'prev_employer_supervisor[]',
                    'prev_employer_start[]',
                    'prev_employer_end[]',
                    'prev_employer_duties[]'
                ]
            },
            {
                ativo: formData['radio-education'] === 'YES',
                campos: [
                    'edu_institution[]',
                    'edu_address[]',
                    'edu_city[]',
                    'edu_state[]',
                    'edu_course[]',
                    'edu_start[]',
                    'edu_end[]'
                ]
            }
        ];

        for (const grupo of gruposRepetiveis) {
            if (!grupo.ativo) continue;

            const valoresPorCampo = grupo.campos.map(function(campo) {
                const valor = formData[campo];

                if (Array.isArray(valor)) return valor;
                if (valor === undefined || valor === null) return [];
                return [valor];
            });

            const totalItens = Math.max(
                ...valoresPorCampo.map(function(valores) {
                    return valores.length;
                }),
                0
            );

            const camposAusentes = [];

            for (let indice = 0; indice < totalItens; indice++) {
                grupo.campos.forEach(function(campo, indiceCampo) {
                    const valor = valoresPorCampo[indiceCampo][indice];

                    if (!String(valor || '').trim()) {
                        camposAusentes.push(`${campo}[${indice}]`);
                    }
                });
            }

            if (totalItens === 0 || camposAusentes.length > 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Preencha todos os campos obrigatórios dos blocos selecionados de trabalho e educação.',
                    campos_ausentes: camposAusentes
                });
            }
        }
        const modo = String(formData.modo || 'unico').trim().toLowerCase();

        // ============================================================
        // 4. FLUXO NORMAL (primeira vez OU bloqueio desligado)
        //    Aqui SIM faz upsert em clientes
        // ============================================================

        // 🆕 4.1. Verifica se é modo familiar (vinculação de dependentes)
        let clienteTitularId = null;
        let telefoneFinal = cleanPhone; // O telefone que vai pro banco

        if (modo === 'familiar' && formData.telefone_titular) {
            // O frontend mandou o telefone do pai/mãe
            const telefoneTitular = limparTelefone(formData.telefone_titular);

            // Busca o titular no banco
            const { data: titular } = await supabase
                .from('clientes')
                .select('id, telefone, telefone_vinculacao')
                .eq('telefone', telefoneTitular)
                .maybeSingle();

            if (titular) {
                clienteTitularId = titular.id;

                // Verifica se o form mandou um telefone próprio ou se usa o do titular
                if (cleanPhone === telefoneTitular || !cleanPhone) {
                    // Criança/adulto sem tel próprio: usa o sufixo (-01, -02)
                    const base = (titular.telefone_vinculacao || titular.telefone).replace(/-\d+$/, '').replace(/\D/g, '');
                    const sufixo = await proximoSufixoFamiliar(base);
                    telefoneFinal = `${base}-${sufixo}`;
                    console.log(`👨‍👩‍👧 Familiar vinculado: ${nomeValido} (telefone ${telefoneFinal})`);
                } else {
                    console.log(`👨‍👩‍👧 Familiar com telefone próprio: ${nomeValido} (telefone ${telefoneFinal})`);
                }
            }
        }

        // 4.2. Upsert com os dados finais
        const { data: clienteData, error: clienteError } = await supabase
            .from('clientes')
            .upsert({
                telefone: telefoneFinal,
                nome: nomeValido,
                email: emailValido,
                consulado: consulado || '',
                cpf: cpf || null,
                data_nascimento: dobForm || null,   // 🆕 Salva DOB no cliente
                data_contato: new Date().toISOString(),
                status: 'formulario_enviado',
                tipo_contato: 'cliente',
                silenciar_bot: true,
                onboarding_completo: true,
                cliente_titular_id: clienteTitularId, // 🆕 Vincula ao titular
                updated_at: new Date().toISOString()
            }, { onConflict: 'telefone' })
            .select('id, telefone')
            .single();
        if (clienteError) {
            console.error('❌ Erro ao salvar cliente:', clienteError);
            return res.status(500).json({ success: false, message: 'Erro ao salvar cliente', error: clienteError.message });
        }
        console.log('✅ Cliente salvo:', clienteData);

        // 4.1. Cria/atualiza form_ds160 e verifica a gravação
        let formSaveError = null;
        try {
            if (formExistente) {
                const { error } = await supabase
                    .from('form_ds160')
                    .update({
                        dados_formulario: formData,
                        status: 'enviado',
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', formExistente.id)
                    .select('id')
                    .single();
                formSaveError = error;
            } else {
                const { error } = await supabase
                    .from('form_ds160')
                    .insert({
                        cliente_id: clienteData.id,
                        id_cliente: clienteData.id,
                        dados_formulario: formData,
                        status: 'enviado',
                        created_at: new Date().toISOString(),
                        updated_at: new Date().toISOString()
                    })
                    .select('id')
                    .single();
                formSaveError = error;
            }
        } catch (err) {
            formSaveError = err;
        }

        if (formSaveError) {
            console.error('❌ Erro ao salvar form_ds160:', formSaveError.message || formSaveError);
            return res.status(500).json({
                success: false,
                message: 'Erro ao salvar formulário DS-160.'
            });
        }

            try {
            const primeiroNome = nomeValido.split(' ')[0];
            const mensagemWhats = `🎉 *Olá ${primeiroNome}!*\n\nRecebemos seu formulário DS-160 com sucesso! ✅\n\n📋 *Dados recebidos:*\n👤 Nome: ${nomeValido}\n📧 Email: ${emailValido}\n📱 Telefone: ${cleanPhone}\n🏛️ Consulado: ${consulado || 'Não informado'}\n\n⏳ *Próximos passos:*\n1️⃣ Nossa equipe fará a análise dos dados\n2️⃣ Você receberá a confirmação no Whatsapp\n3️⃣ Iniciaremos o agendamento da entrevista\n\n📱 Dúvidas? Fale conosco: [Fale com nosso especialista](https://wa.me/5521974601812)` +
                rodapePortal() +
                `\n\n🌟 *GetVisa Assessoria - Seu visto americano com segurança!* 🇺🇸`;
            await enviarWhatsApp(cleanPhone, mensagemWhats);
        } catch (whatsError) { console.error('❌ Erro ao enviar notificação WhatsApp:', whatsError); }
        // GERA PDF DO FORMULÁRIO
        let pdfBuffer = null;
        try {
            const { data: formDataSaved, error: formError } = await supabase
                .from('form_ds160')
                .select('*')
                .eq('cliente_id', clienteData.id)
                .maybeSingle();
            if (!formError && formDataSaved) {
                const dadosParaPDF = formDataSaved.dados_formulario || formDataSaved;
                pdfBuffer = await gerarPDF_DS160(dadosParaPDF);
                console.log('✅ PDF gerado com sucesso:', clienteData.id);
            } else {
                console.log('⚠️ Form não encontrado:', formError);
            }
        } catch (pdfError) {
            console.error('❌ Erro ao gerar PDF:', pdfError);
        }


        try {
            const emailEquipe = process.env.EMAIL_DESTINO_EQUIPE || 'contato@getvisa.com.br';
            const emailOptions = {
                from: 'GetVisa <contato@getvisa.com.br>',
                to: emailEquipe,
                subject: `🆕 Novo formulário DS-160 - ${nomeValido}`,
                html: `<h2>📋 Novo formulário DS-160 recebido!</h2><p><strong>👤 Nome:</strong> ${nomeValido}</p><p><strong>📱 Telefone:</strong> ${cleanPhone}</p><p><strong>📧 E-mail:</strong> ${emailValido}</p><p><strong>🏛️ Consulado:</strong> ${consulado || 'Não informado'}</p><p><strong>📅 Data:</strong> ${new Date().toLocaleString('pt-BR')}</p><hr><p>📌 <strong>PDF em anexo</strong> com todos os dados do formulário.</p><p>📱 Entre em contato com o cliente para dar início ao processo.</p><p>🗂️ Acesse o painel: https://app.getvisa.com.br/painel</p>`
            };
            if (pdfBuffer) {
                emailOptions.attachments = [{ filename: `DS160_${nomeValido.replace(/[^a-zA-Z0-9]/g,'_')}_${Date.now()}.pdf`, content: pdfBuffer.toString('base64') }];
            }
            await resend.emails.send(emailOptions);
        } catch (emailError) { console.error('❌ Erro ao enviar e-mail para equipe:', emailError); }

        try {
            if (emailValido && emailValido.trim()) {
                const primeiroNome = nomeValido.split(' ')[0];
                const emailOptionsCliente = {
                    from: 'GetVisa <contato@getvisa.com.br>',
                    to: emailValido,
                    subject: `📋 Seu formulário DS-160 - ${nomeValido}`,
                    html: `<h2>✅ Olá ${primeiroNome}!</h2><p>Recebemos seu formulário DS-160 com sucesso!</p><p><strong>📅 Data de envio:</strong> ${new Date().toLocaleString('pt-BR')}</p><hr><p><strong>📌 Próximos passos:</strong></p><ol><li><strong>Revise o PDF em anexo</strong> – confira se todos os dados estão corretos.</li><li><strong>Aguardar contato da nossa equipe</strong> – em até 24h entraremos em contato.</li><li><strong>Iniciaremos o agendamento</strong> da entrevista no Consulado.</li></ol><hr><p>🔗 <strong>Acesse nosso site:</strong> <a href="https://getvisa.com.br">getvisa.com.br</a></p><p>📱 <strong>Fale conosco:</strong> <a href="https://wa.me/5521974601812">WhatsApp</a></p><p style="color:#666;font-size:12px;">Este e-mail foi enviado automaticamente. Por favor, não responda.</p>`
                };
                if (pdfBuffer) {
                    emailOptionsCliente.attachments = [{ filename: `DS160_${nomeValido.replace(/[^a-zA-Z0-9]/g,'_')}_${Date.now()}.pdf`, content: pdfBuffer.toString('base64') }];
                }
                await resend.emails.send(emailOptionsCliente);
            }
        } catch (emailClienteError) { console.error('❌ Erro ao enviar e-mail para cliente:', emailClienteError); }

        try {
            await enviarWhatsApp(process.env.ADMIN_PHONE, `📋 *NOVO FORMULÁRIO DS-160 RECEBIDO!*\n\n👤 Nome: ${nomeValido}\n📱 Telefone: ${cleanPhone}\n📧 Email: ${emailValido}\n🏛️ Consulado: ${consulado || 'Não informado'}\n\n📱 Entre em contato com o cliente para dar início ao processo.`);
        } catch (err) {}

        res.json({ success: true, message: 'Formulário recebido com sucesso!', data: { nome: nomeValido, email: emailValido, telefone: cleanPhone } });
    } catch (error) {
        console.error('❌ Erro ao processar formulário:', error);
        res.status(500).json({ success: false, message: 'Erro ao processar formulário', error: error.message });
    }
});

// ============================================================
// NOTIFICAÇÃO: CPF divergente entre banco e form de passaporte
// ============================================================
async function notificarCpfDivergente(clienteExistente, cpf4Form) {
    try {
        const zapEquipe = process.env.WHATSAPP_EQUIPE || process.env.ADMIN_PHONE || '5521974601812';
        const msg = `⚠️ *CPF DIVERGENTE — VERIFICAR*\n\n` +
            `👤 *Cliente:* ${clienteExistente.nome}\n` +
            `📱 *Telefone:* ${clienteExistente.telefone}\n\n` +
            `*Banco:* ${clienteExistente.cpf_ultimos4}\n` +
            `*Form:* ${cpf4Form}\n\n` +
            `📌 O cliente preencheu o form de passaporte com CPF diferente do que está no cadastro. ` +
            `Verificar com ele antes de prosseguir.\n\n` +
            `🗂️ Cliente ID: ${clienteExistente.id}`;

        await enviarWhatsApp(zapEquipe, msg);
        console.log(`📱 Notificação de CPF divergente enviada para equipe`);
    } catch (err) {
        console.error('❌ Erro ao notificar CPF divergente:', err);
    }
}

// ============================================================
// POST /api/submit-passaporte
// Grava solicitação de passaporte direto no Supabase
// ============================================================
app.post('/api/submit-passaporte', async (req, res) => {
    try {
        const dados = { ...(req.body || {}) };
        const camposTextoMaiusculos = [
            'full_name', 'nacionalidade', 'pais_nascimento', 'estado_nascimento',
            'cidade_nascimento', 'nome_anterior', 'certidao_dados', 'nome_pai',
            'nome_mae', 'doc_numero', 'doc_orgao_emissor',
            'passaporte_anterior_numero', 'bo_numero', 'bo_delegacia',
            'militar_numero', 'militar_orgao', 'profissao', 'endereco_rua',
            'endereco_numero', 'endereco_complemento', 'endereco_bairro', 'text-74'
        ];

        for (const campo of camposTextoMaiusculos) {
            if (typeof dados[campo] === 'string') {
                dados[campo] = dados[campo].trim().toLocaleUpperCase('pt-BR');
            }
        }

        if (typeof dados['email-1'] === 'string') {
            dados['email-1'] = dados['email-1'].trim().toLowerCase();
        }

        const modo = dados.modo === 'familiar' ? 'familiar' : 'unico';

        // 1. Validação mínima
        const nome = String(dados.full_name || '').trim();
        const email = String(dados['email-1'] || '').trim();
        const cpfRaw = String(dados.cpf || '').trim();
        const cpfLimpo = cpfRaw.replace(/\D/g, '');
        const cpf4 = cpfLimpo.slice(-4);
        const cidade = String(dados['text-74'] || '').trim();

        if (!nome) {
            return res.status(400).json({ ok: false, erro: 'Nome é obrigatório.' });
        }
        if (cpfLimpo.length !== 11) {
            return res.status(400).json({ ok: false, erro: 'CPF completo (11 dígitos) é obrigatório.' });
        }

                // 2. Telefone real
        let telefoneRealVal = limparTelefone(dados.phone);
        if (!telefoneRealVal) {
            return res.status(400).json({ ok: false, erro: 'Telefone inválido.' });
        }

        let telefoneVinculacao = null;
        let titularId = null;

                if (modo === 'familiar') {
            // 🆕 Se NÃO tem titular_id, é o cadastro do Titular principal (não é dependente)
            if (!dados.titular_id) {
                titularId = null;
                telefoneVinculacao = telefoneRealVal;
            } else {
                // Se tem titular_id, é um dependente
                const { data: titular, error: errTit } = await supabase
                    .from('clientes')
                    .select('id, telefone, telefone_vinculacao')
                    .eq('id', dados.titular_id)
                    .maybeSingle();

                if (errTit) throw errTit;
                if (!titular) {
                    return res.status(400).json({ ok: false, erro: 'Titular não encontrado.' });
                }

                titularId = titular.id;
                const base = (titular.telefone_vinculacao || titular.telefone || '')
                    .replace(/-\d+$/, '').replace(/\D/g, '');

                if (!base) {
                    return res.status(400).json({ ok: false, erro: 'Titular sem telefone válido.' });
                }

                const sufixo = await proximoSufixoFamiliar(base);
                telefoneVinculacao = `${base}-${sufixo}`;
                telefoneRealVal = telefoneVinculacao;
            }
        } else {
            // Modo único
            telefoneVinculacao = telefoneRealVal;
        }

        // 3. Feature flag: bloqueio de reenvio (opcional)
        if (process.env.BLOCK_PASSAPORTE_RESUBMIT === 'true') {
            const { data: existente } = await supabase
                .from('form_passaporte')
                .select('id, status')
                .eq('telefone', telefoneRealVal)
                .eq('cpf_ultimos4', cpf4)
                .maybeSingle();

        if (existente) {
                return res.status(409).json({
                    ok: false,
                    erro: 'Já existe uma solicitação de passaporte para este CPF.',
                    ja_enviado: true,
                    status: existente.status
                });
            }
        }

        // 4. Cria/busca cliente (chave: telefone + cpf_ultimos4)
        let clienteId = null;
        let clienteEhNovo = false;

        // 🆕 Busca só por telefone (UNIQUE) — não por cpf_ultimos4
        const { data: clienteExistente, error: errBusca } = await supabase
            .from('clientes')
            .select('id, nome, telefone, telefone_vinculacao, cpf, cpf_ultimos4, tipo_servico, cliente_titular_id')
            .eq('telefone', telefoneRealVal)
            .maybeSingle();

        if (errBusca) throw errBusca;

                if (clienteExistente) {
            clienteId = clienteExistente.id;

            const updates = { updated_at: new Date().toISOString() };
            if (!clienteExistente.telefone_vinculacao) updates.telefone_vinculacao = telefoneVinculacao;
            if (titularId && !clienteExistente.cliente_titular_id) updates.cliente_titular_id = titularId;

            // 🆕 Preenche cpf_ultimos4/cpf se o cliente não tem
            if (!clienteExistente.cpf_ultimos4 && cpf4) {
                updates.cpf_ultimos4 = cpf4;
            }
            if (!clienteExistente.cpf && cpfLimpo) {
                updates.cpf = cpfLimpo;
            }

            // 🆕 Se CPF diverge, alerta a equipe (NÃO atualiza automaticamente)
            if (clienteExistente.cpf_ultimos4 && cpf4 && clienteExistente.cpf_ultimos4 !== cpf4) {
                console.warn(`⚠️ CPF divergente para ${clienteExistente.nome}: banco=${clienteExistente.cpf_ultimos4}, form=${cpf4}`);
                notificarCpfDivergente(clienteExistente, cpf4).catch(e => console.error('Erro ao notificar CPF divergente:', e));
            }

            if (Object.keys(updates).length > 1) {
                await supabase.from('clientes').update(updates).eq('id', clienteId);
            }
        } else {
            console.log('🔍 Cliente novo — inserindo:', {
                modo,
                telefoneRealVal,
                telefoneVinculacao,
                titularId,
                cpf4
            });

            const { data: novoCliente, error: errNovo } = await supabase
                .from('clientes')
                .insert({
                    nome,
                    email: email || null,
                    telefone: telefoneRealVal,
                    telefone_vinculacao: telefoneVinculacao,
                    cpf: cpfLimpo,
                    data_nascimento: dados.data_nascimento || null,
                    status: 'lead',
                    tipo_servico: 'passaporte',
                    tipo_contato: 'lead',
                    cliente_titular_id: titularId
                })
                .select('id')
                .single();

            if (errNovo) throw errNovo;
            clienteId = novoCliente.id;
            clienteEhNovo = true;
        }

        // 5. Insere em form_passaporte
        const {
            _wpnonce, passaporte_submit, _wp_http_referer,
            full_name, 'email-1': _e, phone, 'text-74': _c,
            cpf: _cpf, data_nascimento, sexo,
            modo: _m, titular_id: _t,
            ...resto
        } = dados;

        const { data: formInserido, error: errForm } = await supabase
            .from('form_passaporte')
            .insert({
                cliente_id: clienteId,
                cliente_titular_id: titularId,
                telefone: telefoneRealVal,
                telefone_vinculacao: telefoneVinculacao,
                cpf_ultimos4: cpf4,
                nome,
                email: email || null,
                cidade: cidade || null,
                cpf: cpfLimpo,
                data_nascimento: data_nascimento || null,
                sexo: sexo || null,
                status: 'novo',
                dados_json: {
                    ...resto,
                    _modo: modo,
                    _ip: req.ip || null,
                    _user_agent: req.get('user-agent') || null,
                    _origem: 'express'
                }
            })
            .select('id, created_at')
            .single();

        if (errForm) throw errForm;

               // ============================================================
        // 🆕 GERA PDF E ENVIA E-MAILS (EQUIPE E CLIENTE)
        // ============================================================
        try {
            // 1. Gerar o PDF com pdfkit
            const PDFDocument = require('pdfkit');
            const pdfBuffer = await new Promise((resolve, reject) => {
                const doc = new PDFDocument({ margin: 50 });
                const buffers = [];
                doc.on('data', buffers.push.bind(buffers));
                doc.on('end', () => resolve(Buffer.concat(buffers)));
                doc.on('error', reject);

                // Cabeçalho do PDF
                doc.fontSize(20).fillColor('#003366').text('GetVisa Assessoria', { align: 'center' });
                doc.fontSize(14).fillColor('#333').text('Solicitação de Passaporte', { align: 'center' });
                doc.moveDown();
                doc.fontSize(10).fillColor('#666').text(`Protocolo: ${formInserido.id}`, { align: 'right' });
                doc.text(`Data: ${new Date().toLocaleString('pt-BR')}`, { align: 'right' });
                doc.moveDown(2);

                // Função auxiliar para desenhar as seções
                const escreverSecao = (titulo, campos) => {
                    doc.fontSize(14).fillColor('#003366').text(titulo);
                    doc.moveTo(50, doc.y).lineTo(550, doc.y).strokeColor('#003366').stroke();
                    doc.moveDown(0.5);
                    doc.fontSize(11).fillColor('#333');
                    for (const [label, valor] of Object.entries(campos)) {
                        if (valor && valor !== 'null' && valor !== 'undefined') {
                            doc.text(`${label}: ${valor}`);
                        }
                    }
                    doc.moveDown(1.5);
                };

                escreverSecao('1. Dados Básicos', {
                    'Nome Completo': nome,
                    'E-mail': email,
                    'Telefone': telefoneRealVal,
                    'CPF': cpfLimpo,
                    'Cidade': cidade
                });

                escreverSecao('2. Dados Pessoais', {
                    'Data de Nascimento': formatarDataBR(dados.data_nascimento),
                    'Sexo': dados.sexo,
                    'Raça/Cor': dados.raca_cor,
                    'Estado Civil': dados.estado_civil,
                    'Nacionalidade': dados.nacionalidade,
                    'Naturalidade': `${dados.cidade_nascimento || ''} - ${dados.estado_nascimento || ''}`
                });

                escreverSecao('3. Filiação', {
                    'Pai': dados.nome_pai,
                    'Mãe': dados.nome_mae
                });

                escreverSecao('4. Documentação', {
                    'Tipo de Documento': dados.doc_tipo,
                    'Número do Documento': dados.doc_numero,
                    'Órgão Emissor': dados.doc_orgao_emissor,
                    'UF': dados.doc_uf,
                    'CPF do Responsável': dados.cpf_responsavel
                });

                escreverSecao('5. Passaporte Anterior', {
                    'Possui Passaporte Anterior': dados.possui_passaporte_anterior,
                    'Situação': dados.passaporte_situacao,
                    'Número': dados.passaporte_anterior_numero,
                    'Emissão': formatarDataBR(dados.passaporte_anterior_emissao),
                    'Validade': formatarDataBR(dados.passaporte_anterior_validade)
                });

                if (dados.sexo === 'Masculino') {
                    escreverSecao('6. Situação Militar', {
                        'Tipo': dados.militar_tipo,
                        'Número': dados.militar_numero,
                        'Órgão': dados.militar_orgao
                    });
                }

                escreverSecao('7. Dados Complementares e Endereço', {
                    'Profissão': dados.profissao,
                    'CEP': dados.cep,
                    'Endereço': `${dados.endereco_rua || ''}, ${dados.endereco_numero || ''} ${dados.endereco_complemento || ''}`,
                    'Bairro': dados.endereco_bairro,
                    'Cidade/UF': `${dados['text-74'] || ''} - ${dados.endereco_uf || ''}`
                });

                doc.end();
            });

            const nomeArquivoPdf = `Passaporte_${nome.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`;

            // 2. Enviar e-mail para a EQUIPE (com PDF anexo)
            const emailEquipe = process.env.EMAIL_EQUIPE || 'getvisa.assessoria@gmail.com';
            await resend.emails.send({
                from: 'GetVisa <contato@getvisa.com.br>',
                to: emailEquipe,
                subject: `📄 Novo Pedido de Passaporte - ${nome}`,
                html: `
                <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f9f9f9; padding: 20px; border-radius: 8px;">
                    <div style="background: #003366; color: white; padding: 20px; border-radius: 8px 8px 0 0; text-align: center;">
                        <h2 style="margin: 0;">📄 Novo Pedido de Passaporte</h2>
                        <p style="margin: 5px 0 0; font-size: 14px;">Protocolo: ${formInserido.id.slice(0,8)}</p>
                    </div>
                    <div style="background: white; padding: 20px; border: 1px solid #ddd; border-top: none; border-radius: 0 0 8px 8px;">
                        <p>Olá, equipe! Um novo formulário de passaporte foi recebido.</p>
                        <p><strong>Nome:</strong> ${nome}<br>
                        <strong>E-mail:</strong> ${email}<br>
                        <strong>Telefone:</strong> ${telefoneRealVal}</p>
                        <p>O PDF completo com todos os dados do formulário está em anexo.</p>
                        <div style="margin-top: 30px; text-align: center;">
                            <a href="https://app.getvisa.com.br/painel" style="background: #003366; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; font-weight: bold;">Acessar o Painel Admin</a>
                        </div>
                    </div>
                </div>
                `,
                attachments: [{ filename: nomeArquivoPdf, content: pdfBuffer.toString('base64') }]
            });
            console.log('📧 E-mail enviado para a equipe (com PDF anexo).');

            // 3. Enviar e-mail de CONFIRMAÇÃO para o CLIENTE (se e-mail preenchido)
            if (email && email.trim()) {
                const primeiroNome = nome.split(' ')[0];
                await resend.emails.send({
                    from: 'GetVisa <contato@getvisa.com.br>',
                    to: email,
                    subject: `📄 Recebemos sua solicitação de passaporte!`,
                    html: `
                    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f9f9f9; padding: 20px; border-radius: 8px;">
                        <div style="background: #003366; color: white; padding: 20px; border-radius: 8px 8px 0 0; text-align: center;">
                            <h2 style="margin: 0;">Recebemos seus dados!</h2>
                        </div>
                        <div style="background: white; padding: 20px; border: 1px solid #ddd; border-top: none; border-radius: 0 0 8px 8px;">
                            <p>Olá, <strong>${primeiroNome}</strong>!</p>
                            <p>Confirmamos o recebimento da sua solicitação de passaporte. Nossa equipe já está analisando os dados e, se houver qualquer pendência, entraremos em contato.</p>
                            <p>Em anexo está uma cópia em PDF de todas as informações que você nos enviou. Guarde-a para conferência.</p>
                            <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
                            <p style="color: #666; font-size: 12px; text-align: center;">GetVisa Assessoria - Cuidando do seu visto com carinho.</p>
                        </div>
                    </div>
                    `,
                    attachments: [{ filename: nomeArquivoPdf, content: pdfBuffer.toString('base64') }]
                });
                console.log('📧 E-mail de confirmação enviado para o cliente.');
            }

        } catch (emailError) {
            console.error('❌ Erro ao gerar PDF ou enviar e-mails:', emailError);
        }

        // 4. Enviar confirmação por WhatsApp, respeitando as preferências do cliente.
        try {
            const telefoneWhatsApp = telefoneReal(telefoneRealVal);
            if (telefoneWhatsApp) {
                const primeiroNomeWhatsApp = nome.trim().split(/\s+/)[0];
                const mensagemWhatsApp =
                    `✅ Olá ${primeiroNomeWhatsApp}! Recebemos sua solicitação de passaporte. ` +
                    'Nossa equipe já está analisando os dados e, se houver alguma pendência, entraremos em contato.';

                const enviadoWhatsApp = await enviarWhatsApp(
                    telefoneWhatsApp,
                    mensagemWhatsApp,
                    true
                );

                console.log(enviadoWhatsApp
                    ? '📱 Confirmação de passaporte enviada por WhatsApp.'
                    : '⚠️ Confirmação de passaporte não enviada por WhatsApp.');
            } else {
                console.warn('⚠️ Confirmação de passaporte não enviada: telefone inválido.');
            }
        } catch (whatsError) {
            console.error('❌ Erro ao enviar WhatsApp de confirmação de passaporte:', whatsError);
        }

        // ============================================================
        // ============================================================

        return res.json({
            ok: true,
            id: formInserido.id,
            cliente_id: clienteId,
            cliente_titular_id: titularId,
            telefone: telefoneRealVal,
            telefone_vinculacao: telefoneVinculacao,
            cliente_novo: clienteEhNovo,
            created_at: formInserido.created_at
        });

        return res.json({
            ok: true,
            id: formInserido.id,
            cliente_id: clienteId,
            cliente_titular_id: titularId,
            telefone: telefoneRealVal,
            telefone_vinculacao: telefoneVinculacao,
            cliente_novo: clienteEhNovo,
            created_at: formInserido.created_at
        });

    } catch (err) {
        console.error('❌ Erro em /api/submit-passaporte:', err);
        return res.status(500).json({
            ok: false,
            erro: 'Erro interno ao processar solicitação de passaporte.',
            detalhe: process.env.NODE_ENV !== 'production' ? err.message : undefined
        });
    }
});

// ============================================================
// GET /api/passaporte-titular/:uuid
// Retorna dados básicos do titular (pro banner do form familiar)
// ============================================================
app.get('/api/passaporte-titular/:uuid', async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('clientes')
            .select('id, nome, telefone, telefone_vinculacao')
            .eq('id', req.params.uuid)
            .maybeSingle();

        if (error) throw error;
        if (!data) return res.status(404).json({ ok: false, erro: 'Titular não encontrado.' });

        return res.json({ ok: true, titular: data });
    } catch (err) {
        console.error('❌ Erro em /api/passaporte-titular:', err);
        return res.status(500).json({ ok: false, erro: 'Erro interno.' });
    }
});


app.post(
    '/api/agendamentos/upload-pdf',
    auth.verificarApiKey,
    uploadMemory.single('pdfFile'),
    async (req, res) => {
    console.log('🔥 ROTA /api/agendamentos/upload-pdf CHAMADA!');
    try {
        if (!req.file) return res.status(400).json({ success: false, message: 'Nenhum arquivo enviado.' });
        if (req.file.mimetype !== 'application/pdf') return res.status(400).json({ success: false, message: 'Apenas arquivos PDF são permitidos' });
        const telefone = req.body.telefone || '21985234917';
        if (!telefone || telefone.length < 10) return res.status(400).json({ success: false, message: 'Telefone inválido' });

        const agendamentoService = require('./services/agendamentoService');
        const resultado = await agendamentoService.extractAndSavePdfAgendamentos(req.file.buffer, telefone, { enviarWhatsApp: false });
        if (!resultado.success) return res.status(400).json(resultado);

        const { data: cliente, error: clienteError } = await supabase.from('clientes').select('nome, email, telefone').eq('telefone', telefone).maybeSingle();
        if (clienteError || !cliente) return res.status(404).json({ success: false, message: 'Cliente não encontrado' });

        let casv = resultado.dados?.casv || {};
        let entrevista = resultado.dados?.entrevista || {};

        if ((!casv.data || casv.data === 'A definir') || (!entrevista.data || entrevista.data === 'A definir')) {
            try {
                const pdfText = req.file.buffer.toString('utf8');
                const dataPattern = /(\d{1,2}\/\d{1,2}\/\d{4})/g;
                const datas = pdfText.match(dataPattern) || [];
                const horaPattern = /(\d{1,2}:\d{2})/g;
                const horas = pdfText.match(horaPattern) || [];
                const localPattern = /Consulado\s+Americano\s*[-–]\s*([^\n]+)/gi;
                const localMatch = localPattern.exec(pdfText);
                if (datas.length >= 2) {
                    if (!casv.data || casv.data === 'A definir') casv.data = datas[0];
                    if (!entrevista.data || entrevista.data === 'A definir') entrevista.data = datas[1];
                } else if (datas.length === 1) {
                    if (!casv.data || casv.data === 'A definir') casv.data = datas[0];
                }
                if (horas.length >= 2) {
                    if (!casv.hora || casv.hora === 'A definir') casv.hora = horas[0];
                    if (!entrevista.hora || entrevista.hora === 'A definir') entrevista.hora = horas[1];
                } else if (horas.length === 1) {
                    if (!casv.hora || casv.hora === 'A definir') casv.hora = horas[0];
                }
                if (localMatch) {
                    const local = localMatch[1].trim();
                    if (!casv.local || casv.local === 'A definir') casv.local = `Consulado Americano - ${local}`;
                    if (!entrevista.local || entrevista.local === 'A definir') entrevista.local = `Consulado Americano - ${local}`;
                }
                const protocolPattern = /(?:DS-160|DS160|Protocolo)[:\s]+([A-Z0-9]+)/gi;
                const protocolMatch = protocolPattern.exec(pdfText);
                if (protocolMatch) req.protocolo = protocolMatch[1].trim();
            } catch (textError) {}
        }

        // ============================================================
        // ============================================================
        // PROTEÇÃO: nunca regride se entrevista já foi realizada
        // ============================================================
        const ETAPAS_BLOQUEADAS = [
    'entrevista_realizada',
    'visto_aprovado',
    'visto_recusado',
    'passaporte_retornado'
];

// 🆕 Busca a etapa e os dados antigos para comparar
// ✅ AJUSTE 1: select expandido para trazer também as datas agendadas
const { data: etapaAtualData, error: etapaAtualError } = await supabase
    .from('etapas_processo')
    .select('etapa_atual, data_agendado_casv, data_agendado_entrevista, dados_casv, dados_entrevista')
    .eq('cliente_telefone', telefone)
    .maybeSingle();

if (etapaAtualError) throw etapaAtualError;

// 🆕 TRAVA DE SEGURANÇA: Evita envio duplicado de WhatsApp/E-mail
const dadosCasvAntigos = etapaAtualData?.dados_casv || {};
const dadosEntrevistaAntigos = etapaAtualData?.dados_entrevista || {};

const isDuplicado =
    (casv.data === dadosCasvAntigos.data && casv.hora === dadosCasvAntigos.hora) &&
    (entrevista.data === dadosEntrevistaAntigos.data && entrevista.hora === dadosEntrevistaAntigos.hora) &&
    (casv.data && casv.data !== 'A definir');

if (isDuplicado) {
    console.log(`🛡️ Agendamento idêntico já registrado. Pulando envio de WhatsApp/E-mail para ${telefone}.`);
    return res.json({
        success: true,
        message: 'Este agendamento já foi registrado anteriormente. Nenhuma mensagem duplicada foi enviada.',
        data: { casv, entrevista, protocolo: req.protocolo || null, comunicacoes: { email: false, whatsapp: false } }
    });
}

const etapaAtualNome = etapaAtualData?.etapa_atual || 'formulario_enviado';
const estaBloqueada = ETAPAS_BLOQUEADAS.includes(etapaAtualNome);

const etapaParaGravar = estaBloqueada ? etapaAtualNome : 'agendado_casv';

if (estaBloqueada) {
    console.log(`🛡️ Etapa preservada: ${etapaAtualNome} (entrevista já realizada — não regride)`);
} else {
    console.log(`✅ Etapa avança/atualiza para agendado_casv (de: ${etapaAtualNome})`);
}

// ============================================================
// ✅ AJUSTE 2: calcular timestamps + flags ANTES do upsert
// ============================================================
const timestampCasvNovo = formatarTimestampLocalAgendamento(casv);
const timestampEntrevistaNovo = formatarTimestampLocalAgendamento(entrevista);

const casvTemData = casv.data && casv.data !== 'A definir';
const entrevistaTemData = entrevista.data && entrevista.data !== 'A definir';

// ============================================================
// ✅ AJUSTE 3: upsert com preservação inteligente das datas
//    - Se o PDF trouxe data COM horário → grava o timestamp novo
//    - Se o PDF trouxe data SEM horário (timestamp null) → grava null
//      (NÃO herda horário antigo de outra data)
//    - Se o PDF NÃO trouxe data ('A definir'/vazio) → preserva o valor antigo
// ============================================================
const { error: erroEtapa } = await supabase
    .from('etapas_processo')
    .upsert({
        cliente_telefone: telefone,
        etapa_atual: etapaParaGravar,

        data_agendado_casv: timestampCasvNovo ||
            (casvTemData ? null : etapaAtualData?.data_agendado_casv || null),

        data_agendado_entrevista: timestampEntrevistaNovo ||
            (entrevistaTemData ? null : etapaAtualData?.data_agendado_entrevista || null),

        dados_casv: casv,
        dados_entrevista: entrevista,
        protocolo_ds160: req.protocolo || null,
        data_atualizacao: new Date().toISOString(),
        updated_at: new Date().toISOString()
    }, { onConflict: 'cliente_telefone' });

if (erroEtapa) throw erroEtapa;

let emailEnviado = false;
if (cliente.email) {
    try {
        const emailOptions = {
            from: 'GetVisa <contato@getvisa.com.br>',
            to: cliente.email,
            subject: `📋 Confirmação de Agendamento - ${cliente.nome}`,
            html: `<h2>✅ Olá ${cliente.nome}!</h2><p>Seus agendamentos foram confirmados!</p><h3>📍 CASV (Coleta Biométrica)</h3><p><strong>📅 Data:</strong> ${casv.data || 'A definir'}</p><p><strong>⏰ Horário:</strong> ${casv.hora || 'A definir'}</p><p><strong>📍 Local:</strong> ${casv.local || 'A definir'}</p><h3>📍 ENTREVISTA NO CONSULADO</h3><p><strong>📅 Data:</strong> ${entrevista.data || 'A definir'}</p><p><strong>⏰ Horário:</strong> ${entrevista.hora || 'A definir'}</p><p><strong>📍 Local:</strong> ${entrevista.local || 'A definir'}</p>${req.protocolo ? `<p><strong>📋 Protocolo DS-160:</strong> ${req.protocolo}</p>` : ''}<hr><p><strong>⚠️ IMPORTANTE:</strong></p><ul><li>Leve a <strong>CONFIRMATION IMPRESSA</strong></li><li>Leve seu <strong>PASSAPORTE(S)</strong></li><li>Chegue com 30 minutos de antecedência</li></ul><p>📎 Em anexo o PDF oficial do agendamento.</p><p>🌟 Boa sorte! Estamos com você!</p>`,
            attachments: [{ filename: `Agendamento_${cliente.nome.replace(/[^a-zA-Z0-9]/g,'_')}.pdf`, content: req.file.buffer.toString('base64') }]
        };
        await resend.emails.send(emailOptions);
        emailEnviado = true;
    } catch (e) {}
}

let whatsEnviado = false;
try {
    const todosMembros = resultado.dados?.todosMembros || [];
    let mensagem = `✅ *AGENDAMENTOS CONFIRMADOS - GETVISA*\n\nOlá *${cliente.nome.split(' ')[0]}*! Seus agendamentos foram realizados com sucesso!`;
    if (todosMembros.length) {
        mensagem += `\n\n👨‍👩‍👧‍👦 *Membros da família:*\n`;
        todosMembros.forEach((m, i) => mensagem += `   ${i+1}️⃣ ${m}\n`);
    }
    if (req.protocolo) mensagem += `\n📋 *Protocolo DS-160:* ${req.protocolo}`;
    mensagem += `\n\n📍 *CASV (Coleta Biométrica):*\n📅 ${casv.data || 'A definir'}\n⏰ ${casv.hora || 'A definir'}\n📍 ${casv.local || 'A definir'}\n\n📍 *ENTREVISTA NO CONSULADO:*\n📅 ${entrevista.data || 'A definir'}\n⏰ ${entrevista.hora || 'A definir'}\n📍 ${entrevista.local || 'A definir'}\n\n⚠️ *IMPORTANTE:*\n• Leve a *CONFIRMATION IMPRESSA*\n• Leve seu *PASSAPORTE(S)*\n• Chegue com 30 minutos de antecedência\n\n📎 O PDF oficial foi enviado para seu e-mail.\n\n📱 Dúvidas? [Fale com nosso especialista](https://wa.me/5521974601812)\n\n🌟 *Boa sorte! Estamos com você!*`;
    await enviarWhatsApp(telefone, mensagem);
    whatsEnviado = true;
} catch (e) {}

// Só atualiza status do cliente se não estiver bloqueado
if (!estaBloqueada) {
    await supabase.from('clientes')
        .update({ status: 'agendado_casv', updated_at: new Date().toISOString() })
        .eq('telefone', telefone);

    console.log(`✅ Status cliente atualizado para agendado_casv`);
} else {
    console.log(`🛡️ Status cliente preservado: ${etapaAtualNome}`);
}

res.json({ success: true, message: 'PDF processado e enviado com sucesso!', data: { casv, entrevista, protocolo: req.protocolo || null, comunicacoes: { email: emailEnviado, whatsapp: whatsEnviado } } });
} catch (error) {
    console.error('❌ Erro no upload do PDF:', error);
    res.status(500).json({ success: false, message: 'Erro ao processar PDF', error: error.message });
}
});

app.post('/api/webhook/zapi', async (req, res) => {
    const token = process.env.ZAPI_TOKEN;
    const recebido = req.get('z-api-token');
    const esperado = Buffer.from(typeof token === 'string' ? token : '', 'utf8');
    const valor = Buffer.from(typeof recebido === 'string' ? recebido : '', 'utf8');

    if (!token) return res.status(503).send('Webhook não configurado.');
    if (esperado.length !== valor.length ||
        !crypto.timingSafeEqual(esperado, valor) ||
        req.get('origin') !== 'https://api.z-api.io') {
        return res.status(401).send('Não autorizado.');
    }

    res.status(200).send('OK');
    (async () => {
        try {
            const body = req.body || {};

            // Captura restrita: registra metadados somente com segredo válido.
            // Não baixa o anexo nem registra telefone, conteúdo ou URL completa.
            const documentoUrl = typeof body.document?.documentUrl === 'string'
                ? body.document.documentUrl
                : null;
            const imagemUrl = typeof body.image?.imageUrl === 'string'
                ? body.image.imageUrl
                : null;
            const anexo = documentoUrl
                ? { tipo: 'documento', url: documentoUrl, mimeType: body.document?.mimeType }
                : imagemUrl
                    ? { tipo: 'imagem', url: imagemUrl, mimeType: body.image?.mimeType }
                    : null;

            const telefoneAnexo = body.phone || body.from || '';
            if (anexo &&
                Boolean(telefoneAnexo) &&
                body.isGroup !== true &&
                body.fromMe !== true &&
                body.isStatusReply !== true &&
                body.isNewsletter !== true &&
                body.isBroadcast !== true &&
                body.broadcast !== true &&
                !(typeof telefoneAnexo === 'string' && telefoneAnexo.includes('-group'))) {
                const segredoConfigurado = process.env.ZAPI_TOKEN;
                const segredoRecebido = req.get('z-api-token');
                let autorizado = false;

                if (typeof segredoConfigurado === 'string' &&
                    segredoConfigurado.length > 0 &&
                    typeof segredoRecebido === 'string' &&
                    req.get('origin') === 'https://api.z-api.io') {
                    const esperado = Buffer.from(segredoConfigurado, 'utf8');
                    const recebido = Buffer.from(segredoRecebido, 'utf8');

                    if (esperado.length === recebido.length) {
                        autorizado = crypto.timingSafeEqual(esperado, recebido);
                    }
                }

                if (autorizado) {
                    let dominio = null;
                    try {
                        const urlMidia = new URL(anexo.url);
                        if (urlMidia.protocol === 'https:') {
                            dominio = urlMidia.hostname.toLowerCase();
                        }
                    } catch (_) {}

                    console.log('ZAPI_ATTACHMENT_META', JSON.stringify({
                        tipo: anexo.tipo,
                        instanceId: typeof body.instanceId === 'string'
                            ? body.instanceId.slice(0, 128)
                            : null,
                        messageId: typeof body.messageId === 'string'
                            ? body.messageId.slice(0, 128)
                            : null,
                        mimeType: typeof anexo.mimeType === 'string'
                            ? anexo.mimeType.slice(0, 100)
                            : null,
                        dominio
                    }));
                } else {
                    console.warn('Metadados de anexo não registrados: segredo ausente ou inválido.');
                }
            }

            // Recebe anexos de conversas individuais; o debounce continua exclusivo para texto.
            if (anexo) {
                const telefoneAnexo = body.phone || body.from || '';
                const ignorarAnexo =
                    !telefoneAnexo ||
                    body.isGroup === true ||
                    body.fromMe === true ||
                    body.isStatusReply === true ||
                    body.isNewsletter === true ||
                    body.isBroadcast === true ||
                    body.broadcast === true ||
                    (typeof telefoneAnexo === 'string' && telefoneAnexo.includes('-group'));

                if (ignorarAnexo) return;

                let storagePath = null;
                try {
                    if (!supabase) throw new Error('Supabase indisponível.');

                    const instanceId = typeof body.instanceId === 'string'
                        ? body.instanceId.trim()
                        : '';
                    const messageId = typeof body.messageId === 'string'
                        ? body.messageId.trim()
                        : '';
                    const telefoneSeguro = String(telefoneAnexo).slice(0, 64);

                    if (!instanceId || instanceId.length > 128 ||
                        !messageId || messageId.length > 128 ||
                        !telefoneSeguro) {
                        throw new Error('Identificadores do anexo inválidos.');
                    }

                    const urlMidia = new URL(anexo.url);
                    if (urlMidia.protocol !== 'https:' ||
                        urlMidia.hostname.toLowerCase() !== 'f004.backblazeb2.com' ||
                        urlMidia.username ||
                        urlMidia.password ||
                        (urlMidia.port && urlMidia.port !== '443')) {
                        throw new Error('Domínio do anexo não permitido.');
                    }

                    const extensoes = {
                        'application/pdf': 'pdf',
                        'image/jpeg': 'jpg',
                        'image/png': 'png',
                        'image/webp': 'webp'
                    };
                    const mimeType = typeof anexo.mimeType === 'string'
                        ? anexo.mimeType.split(';')[0].trim().toLowerCase()
                        : '';
                    const extensao = extensoes[mimeType];
                    const limiteBytes = 10 * 1024 * 1024;

                    if (!extensao) throw new Error('Tipo de anexo não permitido.');

                    const { data: existente, error: buscaError } = await supabase
                        .from('form_passaporte_comprovantes_pendentes')
                        .select('id')
                        .eq('instance_id', instanceId)
                        .eq('message_id', messageId)
                        .maybeSingle();

                    if (buscaError) throw buscaError;
                    if (existente) return;

                    const respostaArquivo = await fetch(urlMidia, {
                        redirect: 'error',
                        signal: AbortSignal.timeout(20000),
                        headers: { Accept: mimeType }
                    });

                    if (!respostaArquivo.ok) {
                        throw new Error('Não foi possível baixar o anexo.');
                    }

                    const mimeRemoto = (respostaArquivo.headers.get('content-type') || '')
                        .split(';')[0]
                        .trim()
                        .toLowerCase();

                    if (mimeRemoto &&
                        mimeRemoto !== 'application/octet-stream' &&
                        mimeRemoto !== mimeType) {
                        throw new Error('O tipo recebido não corresponde ao informado.');
                    }

                    const tamanhoInformado = respostaArquivo.headers.get('content-length');
                    if (tamanhoInformado &&
                        (!/^\d+$/.test(tamanhoInformado) ||
                         Number(tamanhoInformado) > limiteBytes)) {
                        throw new Error('Anexo acima do limite permitido.');
                    }

                    const partes = [];
                    let tamanhoTotal = 0;

                    for await (const parte of respostaArquivo.body) {
                        const bufferParte = Buffer.from(parte);
                        tamanhoTotal += bufferParte.length;

                        if (tamanhoTotal > limiteBytes) {
                            await respostaArquivo.body.cancel().catch(() => {});
                            throw new Error('Anexo acima do limite permitido.');
                        }

                        partes.push(bufferParte);
                    }

                    const bufferArquivo = Buffer.concat(partes);
                    const assinaturaValida =
                        (mimeType === 'application/pdf' &&
                            bufferArquivo.subarray(0, 5).toString() === '%PDF-') ||
                        (mimeType === 'image/jpeg' &&
                            bufferArquivo.length >= 3 &&
                            bufferArquivo[0] === 0xff &&
                            bufferArquivo[1] === 0xd8 &&
                            bufferArquivo[2] === 0xff) ||
                        (mimeType === 'image/png' &&
                            bufferArquivo.subarray(0, 8).equals(
                                Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
                            )) ||
                        (mimeType === 'image/webp' &&
                            bufferArquivo.subarray(0, 4).toString() === 'RIFF' &&
                            bufferArquivo.subarray(8, 12).toString() === 'WEBP');

                    if (!bufferArquivo.length || !assinaturaValida) {
                        throw new Error('Conteúdo do anexo inválido.');
                    }

                    const hash = crypto.createHash('sha256')
                        .update(`${instanceId}:${messageId}`)
                        .digest('hex');
                    const nomeArquivo =
                        `comprovante-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${extensao}`;
                    storagePath =
                        `passaporte/comprovantes-pendentes/${hash}-${crypto.randomBytes(6).toString('hex')}.${extensao}`;

                    const { error: uploadError } = await supabase.storage
                        .from('passaporte-documentos')
                        .upload(storagePath, bufferArquivo, {
                            contentType: mimeType,
                            upsert: false
                        });

                    if (uploadError) throw uploadError;

                    const { error: insertError } = await supabase
                        .from('form_passaporte_comprovantes_pendentes')
                        .insert({
                            instance_id: instanceId,
                            message_id: messageId,
                            telefone_remetente: telefoneSeguro,
                            storage_path: storagePath,
                            nome_arquivo: nomeArquivo,
                            mime_type: mimeType,
                            tamanho_bytes: bufferArquivo.length,
                            status: 'pendente'
                        });

                    if (insertError) {
                        await supabase.storage
                            .from('passaporte-documentos')
                            .remove([storagePath]);
                        storagePath = null;

                        if (insertError.code === '23505') {
                            const { data: duplicado, error: duplicadoError } = await supabase
                                .from('form_passaporte_comprovantes_pendentes')
                                .select('id')
                                .eq('instance_id', instanceId)
                                .eq('message_id', messageId)
                                .maybeSingle();

                            if (duplicadoError) throw duplicadoError;
                            if (duplicado) return;
                        }

                        throw insertError;
                    }

                    console.log('Comprovante recebido e armazenado na fila.');
                } catch (_) {
                    if (storagePath) {
                        await supabase.storage
                            .from('passaporte-documentos')
                            .remove([storagePath])
                            .catch(() => {});
                    }
                    console.error('Não foi possível armazenar o anexo recebido pela Z-API.');
                }

                return;
            }

            // ============================================================
            // 🚨 FILTROS DE SEGURANÇA — ignora tipos de mensagem que NÃO
            // devem ser processados pelo bot
            // ============================================================

            // 1. Grupos
            if (body.isGroup === true) {
                console.log('🔇 Mensagem de grupo ignorada');
                return;
            }

            // 2. Mensagens enviadas pelo próprio bot (evita loop)
            if (body.fromMe === true) {
                console.log('🔇 Mensagem do próprio bot ignorada');
                return;
            }

            // 3. Status/Stories do WhatsApp
            if (body.isStatusReply === true) {
                console.log('🔇 Resposta de status ignorada');
                return;
            }

            // 4. Newsletter/Canal
            if (body.isNewsletter === true) {
                console.log('🔇 Mensagem de newsletter/canal ignorada');
                return;
            }

            // 5. Broadcast (listas de transmissão)
            if (body.isBroadcast === true || body.broadcast === true) {
                console.log('🔇 Mensagem de broadcast ignorada');
                return;
            }

            // Extrai telefone e mensagem (formato varia por tipo de payload)
            const telefone = body.phone || body.from || '';
            const mensagem = body.text?.message || body.message || body.text || '';

            if (!telefone || !mensagem) return;

            // Ignora se o telefone tiver sufixo de grupo (defesa extra)
            if (typeof telefone === 'string' && telefone.includes('-group')) {
                console.log('🔇 Telefone com sufixo -group ignorado');
                return;
            }

                        const telefoneLimpo = limparTelefone(telefone);
            
            if (telefoneLimpo) {
                // 🆕 DEBOUNCE: Evita respostas múltiplas para mensagens picadas
                if (userTimeouts.has(telefoneLimpo)) {
                    clearTimeout(userTimeouts.get(telefoneLimpo));
                    console.log(`⏳ Aguardando cliente terminar de digitar... (${telefoneLimpo})`);
                }
                
                const timeoutId = setTimeout(async () => {
                    await processarMensagem(telefoneLimpo, mensagem);
                    userTimeouts.delete(telefoneLimpo);
                }, 3000); // Espera 3 segundos antes de responder
                
                userTimeouts.set(telefoneLimpo, timeoutId);
            }
        } catch (err) { console.error('❌ Erro no webhook:', err); }
    })();
});

app.post('/api/visto-negado', async (req, res) => {
    try {
        const dados = req.body;
        const { nome, email, telefone, quando_negado, motivo_negativa, mudanca_profissional, fortaleceu_vinculos, falha_ds160, problemas_imigracao, observacoes, score } = dados;
        let classificacao = {};
        if (score < 35) classificacao = { tipo: 'urgente', titulo: '⚠️ Seu caso requer atenção urgente!', mensagem: 'Seu perfil apresenta pontos críticos...' };
        else if (score < 65) classificacao = { tipo: 'moderado', titulo: '💡 Potencial Moderado de Sucesso!', mensagem: 'Seu perfil tem pontos positivos...' };
        else classificacao = { tipo: 'forte', titulo: '✅ Forte Potencial de Reversão!', mensagem: 'Parabéns! Seu perfil demonstra um forte potencial...' };

        const { data: avaliacao, error } = await supabase
            .from('form_visto_negado')
            .insert({ nome, email, telefone, quando_negado, motivo_negativa, mudanca_profissional, fortaleceu_vinculos, falha_ds160, problemas_imigracao, observacoes, score, classificacao_tipo: classificacao.tipo, classificacao_titulo: classificacao.titulo, classificacao_mensagem: classificacao.mensagem, created_at: new Date().toISOString() })
            .select()
            .single();
        if (error) return res.status(500).json({ success: false, error: error.message });

        const telefoneLimpo = telefone ? telefone.replace(/\D/g,'') : null;
        if (telefoneLimpo && telefoneLimpo.length >= 10) {
            const { data: existente } = await supabase.from('clientes').select('telefone').eq('telefone', telefoneLimpo).maybeSingle();
            if (existente) {
                await supabase.from('clientes').update({ nome: nome || existente.nome, email: email || existente.email, status: 'visto_negado', updated_at: new Date().toISOString() }).eq('telefone', telefoneLimpo);
            } else {
                await supabase.from('clientes').insert({ telefone: telefoneLimpo, nome: nome || 'Cliente', email: email || '', status: 'visto_negado', data_contato: new Date().toISOString(), onboarding_completo: true });
            }
        }

        try {
            await enviarWhatsApp(process.env.ADMIN_PHONE, `🔔 *NOVA AVALIAÇÃO DE VISTO NEGADO!*\n\n👤 Nome: ${nome || 'Não informado'}\n📱 Telefone: ${telefone || 'Não informado'}\n📧 Email: ${email || 'Não informado'}\n📊 Score: ${score || 0}/100\n🏷️ Classificação: ${classificacao.titulo}\n\n🔗 Acesse o painel para mais detalhes.`);
        } catch (e) {}
        if (telefoneLimpo) {
            const primeiroNome = nome ? nome.split(' ')[0] : 'Cliente';
            let msgCliente = '';
            if (classificacao.tipo === 'urgente') msgCliente = `⚠️ *Olá ${primeiroNome}!* ⚠️\n\nRecebemos sua avaliação de visto negado.\n\n${classificacao.titulo}\n\n${classificacao.mensagem}\n\n📌 Nossa equipe já foi notificada e entrará em contato em até 24h.\n\n📱 Enquanto isso, fale conosco: [Fale com nosso especialista](https://wa.me/5521974601812)`;
            else if (classificacao.tipo === 'moderado') msgCliente = `💡 *Olá ${primeiroNome}!* 💡\n\nRecebemos sua avaliação de visto negado.\n\n${classificacao.titulo}\n\n${classificacao.mensagem}\n\n📌 Nossa equipe fará uma análise detalhada e entrará em contato em breve.\n\n📱 Fale conosco: [Fale com nosso especialista](https://wa.me/5521974601812)`;
            else msgCliente = `✅ *Olá ${primeiroNome}!* ✅\n\nRecebemos sua avaliação de visto negado.\n\n${classificacao.titulo}\n\n${classificacao.mensagem}\n\n📌 Nossa equipe fará uma análise completa e entrará em contato.\n\n📱 Continue acompanhando: [Fale com nosso especialista](https://wa.me/5521974601812)`;
            await enviarWhatsApp(telefoneLimpo, msgCliente);
        }
        res.json({ success: true, message: 'Avaliação recebida com sucesso!', data: avaliacao });
    } catch (error) {
        console.error('❌ Erro ao processar avaliação:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get('/visto-negado', (req, res) => {
    const p = path.join(__dirname, 'public', 'visto-negado.html');
    if (fs.existsSync(p)) res.sendFile(p);
    else res.status(404).send('<h1>Página não encontrada</h1>');
});

app.get('/obrigado-visto-negado', (req, res) => {
    const p = path.join(__dirname, 'public', 'obrigado-visto-negado.html');
    if (fs.existsSync(p)) res.sendFile(p);
    else res.status(404).send('Página não encontrada');
});

app.get('/upload-casv-pdf', (req, res) => {
    const p = path.join(__dirname, 'public', 'upload-casv-pdf.html');
    if (fs.existsSync(p)) res.sendFile(p);
    else res.status(404).send('<h1>📤 Página não encontrada</h1>');
});

app.get('/api/agendamentos', auth.verificarApiKey, async (req, res) => {
    try {
        const { data, error } = await supabase.from('agendamentos').select('*, clientes(nome, telefone)').order('data_agendamento', { ascending: true });
        if (error) return res.status(500).json({ success: false, error: error.message });
        res.json({ success: true, agendamentos: data || [] });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/lembretes', auth.verificarApiKey, async (req, res) => {
    try {
        const { data, error } = await supabase.from('lembretes').select('*, clientes(nome, telefone)').order('data_disparo', { ascending: true });
        if (error) return res.status(500).json({ success: false, error: error.message });
        res.json({ success: true, lembretes: data || [] });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.post('/api/admin/regenerar-pdf', auth.verificarApiKey, async (req, res) => {
    try {
        const { telefone, email, enviar_whatsapp } = req.body;
        if (!telefone) return res.status(400).json({ error: 'Telefone é obrigatório' });
        const telefoneLimpo = limparTelefone(telefone);
        const { data: cliente, error } = await supabase.from('clientes_ativos').select('*').eq('telefone', telefoneLimpo).maybeSingle();
        if (error || !cliente) return res.status(404).json({ error: 'Cliente não encontrado em clientes_ativos' });
        const { data: formulario, error: formError } = await supabase.from('formularios_ds160').select('*').eq('telefone', telefoneLimpo).maybeSingle();
        if (formError || !formulario) return res.status(404).json({ error: 'Dados do formulário não encontrados.' });
        const pdfBuffer = await gerarPDF_DS160(formulario);
        if (email) {
            await resend.emails.send({ from: 'GetVisa <contato@getvisa.com.br>', to: [email], subject: 'PDF Regenerado - DS-160 ' + cliente.nome, html: '<strong>Olá!</strong><br><p>Segue o PDF regenerado.</p>', attachments: [{ filename: 'DS160_' + cliente.nome.replace(/[^a-z0-9]/gi,'_') + '.pdf', content: pdfBuffer.toString('base64') }] });
        }
        if (enviar_whatsapp) {
            await enviarPDFWhatsApp(telefoneLimpo, pdfBuffer, cliente.nome.split(' ')[0]);
        }
        res.json({ success: true, message: 'PDF regenerado com sucesso!' });
    } catch (error) { res.status(500).json({ error: error.message }); }
});

app.get('/api/admin/buscar-formulario/:telefone', auth.verificarApiKey, async (req, res) => {
    try {
        const telefone = req.params.telefone;
        const telefoneLimpo = limparTelefone(telefone);
        const tabelas = ['formularios_ds160', 'clientes_ativos', 'clientes'];
        let dados = null, encontradoEm = null;
        for (const tabela of tabelas) {
            const { data, error } = await supabase.from(tabela).select('*').eq('telefone', telefoneLimpo).maybeSingle();
            if (!error && data) { dados = data; encontradoEm = tabela; break; }
        }
        if (!dados) return res.status(404).json({ error: 'Dados não encontrados' });
        res.json({ success: true, encontrado_em: encontradoEm, dados });
    } catch (error) { res.status(500).json({ error: error.message }); }
});

app.post('/api/clientes/finalizar', auth.verificarApiKey, async (req, res) => {
    try {
        let telefone = req.body.telefone;
        let resultado = req.body.resultado || 'aprovado';
        let observacoes = req.body.observacoes || '';
        let servico = req.body.servico || 'Visto Americano';
        let email = req.body.email || '';
        if (!telefone) return res.status(400).json({ erro: 'Telefone é obrigatório' });
        const { data: cliente, error } = await supabase.from('clientes_ativos').select('*').eq('telefone', telefone).maybeSingle();
        if (error || !cliente) return res.status(404).json({ erro: 'Cliente não encontrado em clientes_ativos' });
        const { data: insertData, error: insertError } = await supabase.from('clientes_finalizados').insert({
            telefone: cliente.telefone, nome: cliente.nome, email: email || null, servico: servico,
            data_inicio: cliente.criado_em || new Date().toISOString(), data_finalizacao: new Date().toISOString(),
            observacoes: observacoes || `Processo finalizado com ${resultado}`,
            created_at: new Date().toISOString(), updated_at: new Date().toISOString()
        }).select().single();
        if (insertError) {
            const { data: updateData, error: updateError } = await supabase.from('clientes_finalizados').update({
                servico, data_finalizacao: new Date().toISOString(), observacoes: observacoes || `Processo finalizado com ${resultado}`, updated_at: new Date().toISOString()
            }).eq('telefone', telefone).select().single();
            if (updateError) return res.status(500).json({ erro: updateError.message });
        }
        await supabase.from('clientes_ativos').delete().eq('telefone', telefone);
        await supabase.from('clientes').delete().eq('telefone', telefone);
        await supabase.from('contatos_amigos').delete().eq('telefone', telefone);
        const nomeCliente = cliente.nome.split(' ')[0] || 'Cliente';
        let msg = resultado === 'recusado' ? `😔 Olá ${nomeCliente}!\n\nInfelizmente seu visto foi recusado...` : `🎉 PARABÉNS, ${nomeCliente}! 🎉\n\nSeu passaporte com o visto foi retornado!`;
        await enviarWhatsApp(telefone, msg);
        res.json({ success: true, message: `Cliente finalizado com ${resultado}` });
    } catch (error) { res.status(500).json({ erro: error.message }); }
});

app.post('/api/admin/logout', (req, res) => {
    if (!req.session) {
        return res.json({ success: true });
    }

    req.session.destroy((error) => {
        if (error) {
            return res.status(500).json({ success: false });
        }

        res.clearCookie('getvisa.sid', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/'
        });

        return res.json({ success: true });
    });
});

app.post('/api/etapas/finalizar', auth.verificarApiKey, async (req, res) => {
    try {
        let telefone = req.body.telefone;
        let etapaFinal = req.body.etapa_final || 'passaporte_retornado';
        let nota = req.body.nota || '';
        if (!telefone) return res.status(400).json({ sucesso: false, erro: 'Telefone é obrigatório' });
        const telefoneLimpo = limparTelefone(telefone);
        let { data: cliente, error } = await supabase.from('clientes_ativos').select('*').eq('telefone', telefoneLimpo).maybeSingle();
        if (!cliente) {
            const f = formatarTelefone(telefoneLimpo);
            const { data: c } = await supabase.from('clientes_ativos').select('*').eq('telefone', f).maybeSingle();
            if (c) cliente = c;
        }
        if (!cliente) return res.status(404).json({ sucesso: false, erro: 'Cliente não encontrado em clientes_ativos' });
        const isAprovado = etapaFinal === 'passaporte_retornado';
        const resultado = isAprovado ? 'aprovado' : 'recusado';
        await supabase.from('clientes_finalizados').insert({
            telefone: cliente.telefone, nome: cliente.nome, email: cliente.email || null,
            servico: 'Visto Americano', data_inicio: cliente.criado_em || new Date().toISOString(),
            data_finalizacao: new Date().toISOString(), observacoes: nota || `Processo finalizado com ${resultado}`,
            created_at: new Date().toISOString(), updated_at: new Date().toISOString()
        });
        await supabase.from('clientes_ativos').delete().eq('telefone', cliente.telefone);
        await supabase.from('clientes').delete().eq('telefone', cliente.telefone);
        await supabase.from('contatos_amigos').delete().eq('telefone', cliente.telefone);
        const nomeCliente = cliente.nome.split(' ')[0] || 'Cliente';
        let msg = resultado === 'recusado' ? `😔 Olá ${nomeCliente}!\n\nInfelizmente seu visto foi recusado...` : `🎉 PARABÉNS, ${nomeCliente}! 🎉\n\nSeu passaporte com o visto foi retornado!`;
        await enviarWhatsApp(cliente.telefone, msg);
        res.json({ sucesso: true, message: `Cliente finalizado com ${resultado}` });
    } catch (error) { res.status(500).json({ sucesso: false, erro: error.message }); }
});

app.get('/api/clientes/finalizados', auth.verificarApiKey, async (req, res) => {
    try {
        const { data, error } = await supabase.from('clientes_finalizados').select('*').order('data_finalizacao', { ascending: false });
        if (error) return res.status(500).json({ success: false, error: error.message });
        res.json({ success: true, finalizados: data || [] });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/clientes/finalizados/:telefone', auth.verificarApiKey, async (req, res) => {
    try {
        const telefone = req.params.telefone;
        const telefoneLimpo = limparTelefone(telefone);
        let { data, error } = await supabase.from('clientes_finalizados').select('*').eq('telefone', telefoneLimpo).maybeSingle();
        if (!data) {
            const f = formatarTelefone(telefoneLimpo);
            const { data: d } = await supabase.from('clientes_finalizados').select('*').eq('telefone', f).maybeSingle();
            data = d;
        }
        if (error || !data) return res.status(404).json({ success: false, error: 'Cliente não encontrado' });
        res.json({ success: true, cliente: data });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.post('/api/clientes/reabrir', auth.verificarApiKey, async (req, res) => {
    try {
        const telefone = req.body.telefone;
        const telefoneLimpo = limparTelefone(telefone);
        let { data: cliente, error } = await supabase.from('clientes_finalizados').select('*').eq('telefone', telefoneLimpo).maybeSingle();
        if (!cliente) {
            const f = formatarTelefone(telefoneLimpo);
            const { data: d } = await supabase.from('clientes_finalizados').select('*').eq('telefone', f).maybeSingle();
            cliente = d;
        }
        if (error || !cliente) return res.status(404).json({ success: false, error: 'Cliente não encontrado em finalizados' });
        await supabase.from('clientes_ativos').insert({ telefone: cliente.telefone, nome: cliente.nome, email: cliente.email || null, criado_em: cliente.data_inicio || new Date().toISOString(), atualizado_em: new Date().toISOString(), status: 'reaberto' });
        await supabase.from('clientes_finalizados').delete().eq('telefone', cliente.telefone);
        await criarEtapaInicial(telefoneLimpo);
        await enviarWhatsApp(cliente.telefone, `🔄 Olá ${cliente.nome.split(' ')[0]}!\n\nSeu processo foi REABERTO pela nossa equipe.\n\n📋 Status: Em andamento\n📍 Etapa atual: Formulário recebido\n\nEm breve nossa equipe entrará em contato.`);
        res.json({ success: true, message: 'Processo reaberto com sucesso' });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/clientes/buscar/:telefone', auth.verificarApiKey, async (req, res) => {
    try {
        const telefone = req.params.telefone;
        const telefoneLimpo = limparTelefone(telefone);
        const { data, error } = await supabase.from('clientes').select('*').eq('telefone', telefoneLimpo).maybeSingle();
        if (error || !data) return res.status(404).json({ success: false, error: 'Cliente não encontrado' });
        res.json({ success: true, cliente: data });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/clientes/ativos', auth.verificarApiKey, async (req, res) => {
    try {
        const { data, error } = await supabase.from('clientes_ativos').select('telefone, nome').order('criado_em', { ascending: false });
        if (error) return res.status(500).json({ success: false, error: error.message });
        res.json({ success: true, ativos: data || [] });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/clientes/listar', auth.verificarApiKey, async (req, res) => {
    try {
        const { data, error } = await supabase.from('clientes').select('*').order('nome', { ascending: true });
        if (error) return res.status(500).json({ success: false, error: error.message });
        res.json({ success: true, clientes: data || [] });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.post('/api/admin/notificar-cliente', auth.verificarApiKey, async (req, res) => {
    try {
        const { telefone, mensagem } = req.body;
        if (!telefone) return res.status(400).json({ error: 'Telefone é obrigatório' });
        const telefoneLimpo = limparTelefone(telefone);
        let cliente = await supabase.from('clientes_ativos').select('*').eq('telefone', telefone).maybeSingle();
        if (!cliente.data) {
            cliente = await supabase.from('clientes_ativos').select('*').eq('telefone', telefoneLimpo).maybeSingle();
        }
        if (!cliente.data) return res.status(404).json({ error: 'Cliente não encontrado' });
        const nomeCliente = cliente.data.nome.split(' ')[0] || 'Cliente';
        const texto = mensagem || `🎉 Olá ${nomeCliente}!\n\nSeu processo foi iniciado com sucesso na GetVisa Assessoria!`;
        await enviarWhatsApp(telefone, texto);
        res.json({ success: true });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.post('/api/etapas/notificar-por-tipo', auth.verificarApiKey, async (req, res) => {
    try {
        const { telefone, tipo, mensagem } = req.body;
        if (!telefone || !tipo) return res.status(400).json({ error: 'Telefone e tipo são obrigatórios' });
        const telefoneLimpo = limparTelefone(telefone);
        const mensagensPadrao = { 'mover_ativo': '🎉 Seu processo foi iniciado na GetVisa!', 'mover_amigo': '🤝 Você foi adicionado como amigo.', 'reabrir': '🔄 Seu processo foi reaberto!', 'atualizacao': '📋 Seu processo foi atualizado.' };
        const msgFinal = mensagem || mensagensPadrao[tipo] || mensagensPadrao.atualizacao;
        await enviarWhatsApp(telefoneLimpo, msgFinal);
        res.json({ success: true });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/etapas/estatisticas', auth.verificarApiKey, async (req, res) => {
    try {
        const { data, error } = await supabase.from('etapas_processo').select('etapa_atual');
        if (error) throw error;
        const estatisticas = {};
        data.forEach(item => { if (!estatisticas[item.etapa_atual]) estatisticas[item.etapa_atual] = 0; estatisticas[item.etapa_atual]++; });
        const total = data.length;
        const resultado = Object.keys(estatisticas).map(etapa => ({ etapa, label: ETAPAS[etapa]?.label || etapa, quantidade: estatisticas[etapa], porcentagem: total > 0 ? ((estatisticas[etapa]/total)*100).toFixed(2) : 0 }));
        res.json({ total_clientes_ativos: total, distribuicao: resultado, ultima_atualizacao: new Date().toISOString() });
    } catch (error) { res.status(500).json({ erro: error.message }); }
});

app.post('/api/admin/atualizar-status', auth.verificarApiKey, async (req, res) => {
    try {
        
        const { telefone, status, observacao, silenciar_bot } = req.body;
        
        if (!telefone || !status) {
            return res.status(400).json({ success: false, message: 'Telefone e status são obrigatórios' });
        }

        // 1. Atualiza a flag de silenciamento (se enviada)
        if (silenciar_bot !== undefined) {
            await supabase
                .from('clientes')
                .update({ silenciar_bot: silenciar_bot })
                .eq('telefone', telefone);
        }

        // 2. Chama a função principal que já faz o avanço de etapa e o upsert
        const resultado = await atualizarStatusCliente(telefone, status, { observacao });
        
        if (resultado.success) {
            res.json({ success: true, message: `Status atualizado para "${status}"`, cliente: resultado.data });
        } else {
            res.status(500).json({ success: false, error: resultado.error });
        }
    } catch (error) { 
        res.status(500).json({ success: false, error: error.message }); 
    }
});

app.post('/api/admin/atualizar-treinamento', auth.verificarApiKey, async (req, res) => {
    try {
        const { telefone, treinamento_data, treinamento_hora, treinamento_local, treinamento_modalidade, treinamento_link } = req.body;
        if (!telefone) return res.status(400).json({ success: false, message: 'Telefone é obrigatório' });
        const treinamento = { data: treinamento_data, hora: treinamento_hora, local: treinamento_local, modalidade: treinamento_modalidade || 'presencial', link: treinamento_link || null };
        const resultado = await salvarTreinamento(telefone, treinamento);
        if (!resultado.success) return res.status(500).json({ success: false, error: resultado.error });
        const { data: cliente } = await supabase.from('clientes').select('nome').eq('telefone', telefone).maybeSingle();
        await enviarNotificacaoEtapa(telefone, 'treinamento_agendado', { nome: cliente?.nome || 'Cliente' });
        res.json({ success: true, message: 'Treinamento atualizado com sucesso!', data: resultado.data });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.post('/api/submit-simulador', async (req, res) => {
    try {
        const dados = req.body;
        const { nome, telefone, email, situacao_profissional, renda, historico_viagens, proposito_viagem, score, classificacao } = dados;
        await supabase.from('avaliacoes').insert({ nome, telefone, email, situacao_profissional, renda, historico_viagens, proposito_viagem, score, classificacao, created_at: new Date().toISOString() });
        const cleanPhone = limparTelefone(telefone);
        if (cleanPhone) {
            await supabase.from('clientes').upsert({ telefone: cleanPhone, nome: nome || 'Cliente', email: email || '', status: 'avaliado', classificacao, score, updated_at: new Date().toISOString() }, { onConflict: 'telefone' });
            const mensagens = {
                'Perfil Forte': `🌟 *Ótimo perfil, ${nome.split(' ')[0]}!*\n\nSua avaliação foi *${classificacao}* com *${score}* pontos.\n\n✅ Você está muito bem preparado! Já pode iniciar o processo do visto.\n\n📋 Vou te enviar o link do formulário DS-160 para começar agora mesmo.\n\n🔗 [Clique aqui para preencher o formulário](https://app.getvisa.com.br/formulario-ds160)\n\nVamos em frente! 🚀`,
                'Perfil Moderado': `📊 *Perfil moderado, ${nome.split(' ')[0]}!*\n\nSua avaliação foi *${classificacao}* com *${score}* pontos.\n\nSeu perfil é bom, mas uma análise com especialista pode aumentar suas chances.\n\n🧑‍💼 Quer agendar uma consultoria gratuita agora?\n\nResponda *SIM* e já te encaminho.`,
                'Perfil Regular': `📉 *Perfil regular, ${nome.split(' ')[0]}!*\n\nSua avaliação foi *${classificacao}* com *${score}* pontos.\n\nAlguns pontos precisam ser ajustados para melhorar suas chances.\n\n🧑‍💼 Recomendo agendar uma consultoria com um especialista.\n\nResponda *SIM* para falar com um especialista.`,
                'Requer Atenção': `⚠️ *Perfil requer atenção, ${nome.split(' ')[0]}!*\n\nSua avaliação foi *${classificacao}* com *${score}* pontos.\n\nÉ importante revisar seu perfil antes de iniciar o processo.\n\n🧑‍💼 Vou encaminhar seu caso para um especialista. Ele entrará em contato em breve.\n\n📱 Enquanto isso, fale conosco: [Fale com nosso especialista](https://wa.me/5521974601812)`
            };
            const msg = mensagens[classificacao] || `Olá ${nome.split(' ')[0]}! Sua avaliação foi *${classificacao}* com *${score}* pontos. Entre em contato para mais informações.`;
            await enviarWhatsApp(cleanPhone, msg);
        }
        await enviarWhatsApp(process.env.ADMIN_PHONE, `🔔 *Nova avaliação recebida!*\n\n👤 Nome: ${nome}\n📱 Telefone: ${telefone}\n📧 Email: ${email || 'Não informado'}\n📊 Classificação: ${classificacao}\n🎯 Score: ${score}/100`);
        res.json({ success: true, message: 'Avaliação recebida com sucesso!' });
    } catch (error) { res.status(500).json({ error: error.message }); }
});

app.get('/simulador-visto-americano', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'simulador-visto-americano.html'));
});

app.get('/health', (req, res) => res.json({ status: 'OK', timestamp: new Date().toISOString(), supabase: !!supabase }));
app.get('/ping', (req, res) => res.send('pong'));
app.get('/api/status', (req, res) => res.json({ status: 'online', port: PORT, timestamp: new Date().toISOString(), supabase: !!supabase }));



// Registra falta confirmada ao CASV pela equipe; a hora agendada é a base do prazo de 48h.
function interpretarDataHoraCasv(dadosCasv) {
    const dataTexto = String(dadosCasv?.data || '').trim();
    const horaTexto = String(dadosCasv?.hora || dadosCasv?.horario || '').trim();
    let partesData = dataTexto.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!partesData) {
        const br = dataTexto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (!br) return null;
        partesData = [br[0], br[3], br[2].padStart(2, '0'), br[1].padStart(2, '0')];
    }
    const hora = horaTexto.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
    if (!hora) return null;
    let horaNum = Number(hora[1]);
    const minuto = Number(hora[2]);
    const meridiano = (hora[3] || '').toUpperCase();
    if (minuto > 59) return null;
    if (meridiano) {
        if (horaNum < 1 || horaNum > 12) return null;
        if (meridiano === 'AM') horaNum = horaNum === 12 ? 0 : horaNum;
        else horaNum = horaNum === 12 ? 12 : horaNum + 12;
    } else if (horaNum > 23) return null;
    const ano = Number(partesData[1]);
    const mes = Number(partesData[2]);
    const dia = Number(partesData[3]);
    const dataValidacao = new Date(Date.UTC(ano, mes - 1, dia));
    if (dataValidacao.getUTCFullYear() !== ano || dataValidacao.getUTCMonth() !== mes - 1 || dataValidacao.getUTCDate() !== dia) return null;
    const isoLocal = `${partesData[1]}-${partesData[2]}-${partesData[3]}T${String(horaNum).padStart(2, '0')}:${String(minuto).padStart(2, '0')}:00-03:00`;
    const resultado = new Date(isoLocal);
    return Number.isNaN(resultado.getTime()) ? null : resultado;
}

function formatarTimestampLocalAgendamento(dadosAgendamento) {
    const dataHora = interpretarDataHoraCasv(dadosAgendamento);
    if (!dataHora) return null;

    const partes = Object.fromEntries(
        new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Sao_Paulo',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hourCycle: 'h23'
        })
            .formatToParts(dataHora)
            .map(({ type, value }) => [type, value])
    );

    return `${partes.year}-${partes.month}-${partes.day} ${partes.hour}:${partes.minute}:${partes.second}`;
}

app.post('/api/admin/clientes/:id/confirmar-falta-casv', auth.verificarAdmin, async (req, res) => {
    try {
        const clienteId = String(req.params.id || '');
        if (!/^[0-9a-f-]{36}$/i.test(clienteId)) {
            return res.status(400).json({ success: false, message: 'Cliente inválido.' });
        }
        if (req.body?.confirmar_falta !== true) {
            return res.status(400).json({ success: false, message: 'Confirme que o cliente realmente faltou ao CASV.' });
        }

        const { data: cliente, error: clienteError } = await supabase
            .from('clientes')
            .select('id, nome')
            .eq('id', clienteId)
            .maybeSingle();
        if (clienteError) throw clienteError;
        if (!cliente) return res.status(404).json({ success: false, message: 'Cliente não encontrado.' });

        let etapa = null;
        const etapaPorIdCliente = await supabase
            .from('etapas_processo')
            .select('data_agendado_casv, dados_casv, updated_at, created_at')
            .eq('id_cliente', clienteId)
            .order('updated_at', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (etapaPorIdCliente.error) throw etapaPorIdCliente.error;
        etapa = etapaPorIdCliente.data;

        if (!etapa) {
            const etapaPorClienteId = await supabase
                .from('etapas_processo')
                .select('data_agendado_casv, dados_casv, updated_at, created_at')
                .eq('cliente_id', clienteId)
                .order('updated_at', { ascending: false })
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (etapaPorClienteId.error) throw etapaPorClienteId.error;
            etapa = etapaPorClienteId.data;
        }
        if (!etapa?.data_agendado_casv && !etapa?.dados_casv) {
            return res.status(409).json({ success: false, message: 'Não há agendamento CASV cadastrado para este cliente.' });
        }

        const casvAgendadoEm = interpretarDataHoraAgendamentoCasv(etapa);
        if (!casvAgendadoEm) {
            return res.status(409).json({ success: false, message: 'O agendamento CASV não tem data e horário válidos. Corrija o cadastro antes de confirmar a falta.' });
        }
        if (casvAgendadoEm.getTime() > Date.now()) {
            return res.status(409).json({ success: false, message: 'O horário do CASV ainda não passou; não é possível registrar falta.' });
        }

        const { data: existente, error: existenteError } = await supabase
            .from('ds160_faltas_casv')
            .select('id, confirmado_em, casv_agendado_em')
            .eq('id_cliente', clienteId)
            .eq('casv_agendado_em', casvAgendadoEm.toISOString())
            .maybeSingle();
        if (existenteError) throw existenteError;
        if (existente) {
            return res.status(409).json({ success: false, message: 'A falta deste agendamento CASV já foi registrada.', falta: existente });
        }

        const { data: falta, error: insertError } = await supabase
            .from('ds160_faltas_casv')
            .insert({
                id_cliente: clienteId,
                casv_agendado_em: casvAgendadoEm.toISOString(),
                confirmado_por: 'equipe'
            })
            .select('id, confirmado_em, casv_agendado_em')
            .single();
        if (insertError) {
            if (insertError.code === '23505') {
                return res.status(409).json({ success: false, message: 'A falta deste agendamento CASV já foi registrada.' });
            }
            throw insertError;
        }

        return res.json({
            success: true,
            message: `Falta ao CASV registrada. O marco de 48 horas é ${new Date(casvAgendadoEm.getTime() + 48 * 60 * 60 * 1000).toISOString()}.`,
            falta
        });
    } catch (error) {
        console.error('Erro ao registrar falta ao CASV:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível registrar a falta ao CASV.' });
    }
});

// Controle auditável do histórico de alterações e do uso único do número DS-160.
function validarUuidDs160(valor) {
    return /^[0-9a-f-]{36}$/i.test(String(valor || ''));
}

app.get('/api/admin/clientes/:id/ds160-controle', auth.verificarAdmin, async (req, res) => {
    try {
        const clienteId = String(req.params.id || '');
        if (!validarUuidDs160(clienteId)) return res.status(400).json({ success: false, message: 'Cliente inválido.' });
        const [historicoRes, alteracoesRes, perfilRes] = await Promise.all([
            supabase.from('ds160_historico_verificacao').select('*').eq('id_cliente', clienteId).maybeSingle(),
            supabase.from('ds160_alteracoes_concluidas').select('*').eq('id_cliente', clienteId).order('concluida_em', { ascending: false }),
            supabase.from('ds160_atualizacoes_perfil').select('*').eq('id_cliente', clienteId).maybeSingle()
        ]);
        const erro = historicoRes.error || alteracoesRes.error || perfilRes.error;
        if (erro) throw erro;
        return res.json({ success: true, historico: historicoRes.data || null, alteracoes: alteracoesRes.data || [], atualizacao_perfil: perfilRes.data || null });
    } catch (error) {
        console.error('Erro ao consultar controle DS-160:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível consultar o controle DS-160.' });
    }
});

app.post('/api/admin/clientes/:id/ds160-controle/verificar-historico', auth.verificarAdmin, async (req, res) => {
    try {
        const clienteId = String(req.params.id || '');
        const houveAlteracao = req.body?.houve_alteracao_anterior;
        if (!validarUuidDs160(clienteId)) return res.status(400).json({ success: false, message: 'Cliente inválido.' });
        if (typeof houveAlteracao !== 'boolean') return res.status(400).json({ success: false, message: 'Informe se houve alteração concluída anteriormente.' });
        const { data: cliente, error: clienteError } = await supabase.from('clientes').select('id').eq('id', clienteId).maybeSingle();
        if (clienteError) throw clienteError;
        if (!cliente) return res.status(404).json({ success: false, message: 'Cliente não encontrado.' });
        const agora = new Date().toISOString();
        const { data, error } = await supabase.from('ds160_historico_verificacao').upsert({
            id_cliente: clienteId,
            houve_alteracao_anterior: houveAlteracao,
            verificado_em: agora,
            verificado_por: 'equipe',
            observacao: String(req.body?.observacao || '').trim()
        }, { onConflict: 'id_cliente' }).select('*').single();
        if (error) throw error;
        if (houveAlteracao) {
            const { data: existente, error: buscaError } = await supabase.from('ds160_alteracoes_concluidas')
                .select('id').eq('id_cliente', clienteId).eq('origem', 'historico_anterior').limit(1).maybeSingle();
            if (buscaError) throw buscaError;
            if (!existente) {
                const { error: legadoError } = await supabase.from('ds160_alteracoes_concluidas').insert({
                    id_cliente: clienteId, campos: ['historico_anterior'], observacao: 'Alteração concluída anterior à implantação deste controle.', origem: 'historico_anterior', concluida_por: 'equipe'
                });
                if (legadoError) throw legadoError;
            }
        }
        return res.json({ success: true, message: 'Histórico DS-160 registrado.', historico: data });
    } catch (error) {
        console.error('Erro ao registrar verificação do histórico DS-160:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível registrar o histórico DS-160.' });
    }
});

app.post('/api/admin/clientes/:id/ds160-controle/alteracao-concluida', auth.verificarAdmin, async (req, res) => {
    try {
        const clienteId = String(req.params.id || '');
        const campos = Array.isArray(req.body?.campos) ? [...new Set(req.body.campos.map(v => String(v || '').trim()).filter(Boolean))] : [];
        const observacao = String(req.body?.observacao || '').trim();
        if (!validarUuidDs160(clienteId)) return res.status(400).json({ success: false, message: 'Cliente inválido.' });
        if (!campos.length || campos.length > 30) return res.status(400).json({ success: false, message: 'Informe de 1 a 30 campos alterados.' });
        if (!observacao) return res.status(400).json({ success: false, message: 'Descreva a alteração concluída.' });
        const { data: historico, error: histError } = await supabase.from('ds160_historico_verificacao')
            .select('houve_alteracao_anterior').eq('id_cliente', clienteId).maybeSingle();
        if (histError) throw histError;
        if (!historico) return res.status(409).json({ success: false, message: 'Verifique primeiro se houve alteração anterior no DS-160.' });
        const { data, error } = await supabase.from('ds160_alteracoes_concluidas').insert({
            id_cliente: clienteId, campos, observacao, origem: 'equipe', concluida_por: 'equipe'
        }).select('*').single();
        if (error) throw error;
        return res.json({ success: true, message: 'Alteração concluída registrada. Foi gerado um novo DS-160 e número.', alteracao: data });
    } catch (error) {
        console.error('Erro ao registrar alteração concluída do DS-160:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível registrar a alteração concluída.' });
    }
});

app.post('/api/admin/clientes/:id/ds160-controle/atualizacao-numero-usada', auth.verificarAdmin, async (req, res) => {
    try {
        const clienteId = String(req.params.id || '');
        const alteracaoId = String(req.body?.alteracao_id || '');
        if (!validarUuidDs160(clienteId) || !validarUuidDs160(alteracaoId)) return res.status(400).json({ success: false, message: 'Cliente ou alteração inválidos.' });
        const { data: alteracao, error: alteracaoError } = await supabase.from('ds160_alteracoes_concluidas')
            .select('id').eq('id', alteracaoId).eq('id_cliente', clienteId).maybeSingle();
        if (alteracaoError) throw alteracaoError;
        if (!alteracao) return res.status(409).json({ success: false, message: 'Registre primeiro a alteração concluída correspondente.' });
        const { data, error } = await supabase.from('ds160_atualizacoes_perfil').insert({
            id_cliente: clienteId, alteracao_id: alteracaoId, atualizado_por: 'equipe'
        }).select('*').single();
        if (error?.code === '23505') return res.status(409).json({ success: false, message: 'A atualização única do número DS-160 no perfil já foi usada.' });
        if (error) throw error;
        return res.json({ success: true, message: 'Uso da atualização única do número DS-160 registrado.', atualizacao_perfil: data });
    } catch (error) {
        console.error('Erro ao registrar atualização do número DS-160:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível registrar o uso da atualização do número.' });
    }
});

app.post('/api/admin/atualizar-status-passaporte', auth.verificarApiKey, async (req, res) => {
    try {
        const { form_passaporte_id, status, observacao } = req.body || {};
        const statusLabels = {
            novo: 'Recebido',
            em_analise: 'Em análise',
            pendencia: 'Pendência',
            processo_aberto_pf: 'Abertura do processo na Polícia Federal',
            aguardando_pagamento_taxa_pf: 'Aguardando pagamento da taxa da Polícia Federal',
            taxa_pf_paga: 'Taxa da Polícia Federal paga',
            aguardando_agendamento_pf: 'Aguardando agendamento na Polícia Federal',
            agendado_pf: 'Agendado na Polícia Federal',
            aguardando_pagamento_assessoria: 'Aguardando pagamento da assessoria',
            assessoria_paga: 'Assessoria paga',
            aguardando_emissao: 'Aguardando emissão',
            concluido: 'Concluído'
        };
        const statusPermitidos = new Set(Object.keys(statusLabels));

        if (!form_passaporte_id || !status) {
            return res.status(400).json({
                success: false,
                message: 'ID da solicitação e status são obrigatórios.'
            });
        }

        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(form_passaporte_id)) {
            return res.status(400).json({ success: false, message: 'ID da solicitação inválido.' });
        }

        if (!statusPermitidos.has(status)) {
            return res.status(400).json({ success: false, message: 'Status de passaporte inválido.' });
        }

        if (observacao !== undefined && observacao !== null &&
            (typeof observacao !== 'string' || observacao.length > 200)) {
            return res.status(400).json({ success: false, message: 'Observação inválida (máximo de 200 caracteres).' });
        }

        const { data: existente, error: buscaError } = await supabase
            .from('form_passaporte')
            .select('id, status, nome, telefone')
            .eq('id', form_passaporte_id)
            .maybeSingle();

        if (buscaError) {
            console.error('Erro ao buscar solicitação de passaporte:', buscaError);
            return res.status(500).json({ success: false, message: 'Não foi possível localizar a solicitação.' });
        }
        if (!existente) {
            return res.status(404).json({ success: false, message: 'Solicitação de passaporte não encontrada.' });
        }

        const atualizacao = {
            status,
            updated_at: new Date().toISOString()
        };

        if (typeof observacao === 'string' && observacao.trim()) {
            atualizacao.observacoes = observacao.trim();
        }

        const { data, error } = await supabase
            .from('form_passaporte')
            .update(atualizacao)
            .eq('id', form_passaporte_id)
            .select('id, status, observacoes, updated_at')
            .maybeSingle();

        if (error) {
            console.error('Erro ao atualizar status da solicitação de passaporte:', error);
            return res.status(500).json({ success: false, message: 'Não foi possível atualizar a solicitação.' });
        }
        if (!data) {
            return res.status(404).json({ success: false, message: 'Solicitação de passaporte não encontrada.' });
        }

        let whatsapp = 'sem_mudanca';
        if (data.status !== existente.status) {
            if (!existente.telefone) {
                whatsapp = 'sem_telefone';
            } else {
                const primeiroNome = existente.nome?.trim().split(/\s+/)[0] || 'Cliente';
                const mensagem = `📢 Olá ${primeiroNome}! O andamento da sua solicitação de passaporte foi atualizado.\n\n📌 Nova etapa: ${statusLabels[data.status]}`;

                const enviado = await enviarWhatsApp(existente.telefone, mensagem, true);
                whatsapp = process.env.DISABLE_WHATSAPP === 'true'
                    ? 'simulado'
                    : enviado ? 'enviado' : 'falhou_ou_bloqueado';
            }
        }

        return res.json({ success: true, pedido: data, whatsapp });
    } catch (error) {
        console.error('Erro inesperado ao atualizar solicitação de passaporte:', error);
        return res.status(500).json({ success: false, message: 'Erro interno ao atualizar a solicitação.' });
    }
});

app.post(
    '/api/admin/passaportes/:id/enviar-boleto',
    auth.verificarAdmin,
    uploadMemory.single('pdfFile'),
    async (req, res) => {
        let storagePath = null;
        try {
            const formPassaporteId = String(req.params.id || '');
            if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(formPassaporteId)) {
                return res.status(400).json({ success: false, message: 'Solicitação de passaporte inválida.' });
            }
            if (!req.file || req.file.mimetype !== 'application/pdf') {
                return res.status(400).json({ success: false, message: 'Selecione um arquivo PDF.' });
            }
            const cabecalhoPdf = req.file.buffer.subarray(0, 1024).toString('latin1');
            if (!cabecalhoPdf.includes('%PDF-')) {
                return res.status(400).json({ success: false, message: 'O conteúdo enviado não parece ser um PDF válido.' });
            }
            const modoArmazenamentoTeste = process.env.PASSPORT_GUIDE_STORAGE_ONLY === 'true';
            if (process.env.DISABLE_WHATSAPP === 'true' && !modoArmazenamentoTeste) {
                return res.status(409).json({ success: false, message: 'Envio real de WhatsApp está desativado neste ambiente.' });
            }

            const { data: pedido, error: pedidoError } = await supabase
                .from('form_passaporte')
                .select('id, nome, telefone')
                .eq('id', formPassaporteId)
                .maybeSingle();

            if (pedidoError) throw pedidoError;
            if (!pedido) return res.status(404).json({ success: false, message: 'Solicitação não encontrada.' });
            if (!pedido.telefone) {
                return res.status(400).json({ success: false, message: 'O pedido não tem telefone cadastrado.' });
            }

            const codigo = modoArmazenamentoTeste
                ? null
                : crypto.randomBytes(4).toString('hex').toUpperCase();
            const nomeArquivo = `Guia_Taxa_PF_${formPassaporteId.slice(0, 8)}.pdf`;
            storagePath = `passaporte/${formPassaporteId}/boleto-${Date.now()}-${crypto.randomBytes(5).toString('hex')}.pdf`;

            const { error: uploadError } = await supabase.storage
                .from('passaporte-documentos')
                .upload(storagePath, req.file.buffer, {
                    contentType: 'application/pdf',
                    upsert: false
                });

            if (uploadError) throw uploadError;

            const { data: documento, error: documentoError } = await supabase
                .from('form_passaporte_documentos')
                .insert({
                    form_passaporte_id: formPassaporteId,
                    tipo: 'boleto_pf',
                    status: 'armazenado',
                    storage_path: storagePath,
                    nome_arquivo: nomeArquivo,
                    mime_type: 'application/pdf',
                    tamanho_bytes: req.file.size,
                    codigo_confirmacao: codigo
                })
                .select('id')
                .single();

            if (documentoError) {
                await supabase.storage.from('passaporte-documentos').remove([storagePath]);
                throw documentoError;
            }

            if (modoArmazenamentoTeste) {
                return res.status(200).json({
                    success: true,
                    modo_teste: true,
                    message: 'PDF armazenado e registrado. Nenhuma mensagem foi enviada.'
                });
            }

            const pdfEnviado = await enviarPDFWhatsApp(
                pedido.telefone,
                req.file.buffer,
                pedido.nome,
                nomeArquivo
            );

            if (!pdfEnviado) {
                return res.status(502).json({
                    success: false,
                    message: 'A guia foi armazenada, mas o envio do PDF pelo WhatsApp não foi confirmado.'
                });
            }

            const { error: atualizacaoError } = await supabase
                .from('form_passaporte_documentos')
                .update({ status: 'enviado', enviado_em: new Date().toISOString() })
                .eq('id', documento.id);

            if (atualizacaoError) throw atualizacaoError;

            const primeiroNome = pedido.nome?.trim().split(/\s+/)[0] || 'Cliente';
            const mensagem = `Olá ${primeiroNome}! Segue a guia da taxa oficial da Polícia Federal para o seu passaporte.\n\nEsta é a taxa do governo; não é o pagamento dos serviços da GetVisa.\n\nPara confirmar que recebeu a guia, responda: RECEBI ${codigo.slice(0, 4)}-${codigo.slice(4)}. Essa confirmação registra apenas o recebimento, não o pagamento.`;

            const textoEnviado = await enviarWhatsApp(pedido.telefone, mensagem);
            if (!textoEnviado) {
                return res.status(502).json({
                    success: false,
                    documento_enviado: true,
                    codigo_confirmacao: `${codigo.slice(0, 4)}-${codigo.slice(4)}`,
                    message: 'O PDF foi enviado, mas a instrução de confirmação não foi. O código aparece para a equipe.'
                });
            }


            return res.json({
                success: true,
                message: 'Guia enviada pelo WhatsApp.',
                codigo_confirmacao: `${codigo.slice(0, 4)}-${codigo.slice(4)}`
            });
        } catch (error) {
            console.error('Erro ao enviar guia de passaporte:', error);
            return res.status(500).json({ success: false, message: 'Não foi possível enviar a guia.' });
        }
    }
);

app.get('/api/admin/passaporte/comprovantes-pendentes', auth.verificarAdmin, async (req, res) => {
    try {
        const { data, error } = await supabase
            .from('form_passaporte_comprovantes_pendentes')
            .select('id, telefone_remetente, nome_arquivo, mime_type, tamanho_bytes, recebido_em')
            .eq('status', 'pendente')
            .order('recebido_em', { ascending: false })
            .limit(100);

        if (error) throw error;
        return res.json({ success: true, comprovantes: data || [] });
    } catch (error) {
        console.error('Erro ao listar comprovantes pendentes:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível carregar a fila.' });
    }
});

app.get('/api/admin/passaporte/comprovantes-pendentes/:id/arquivo', auth.verificarAdmin, async (req, res) => {
    try {
        const id = String(req.params.id || '');
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
            return res.status(400).send('Comprovante inválido.');
        }

        const { data: comprovante, error } = await supabase
            .from('form_passaporte_comprovantes_pendentes')
            .select('storage_path, nome_arquivo, mime_type')
            .eq('id', id)
            .eq('status', 'pendente')
            .maybeSingle();

        if (error) throw error;
        if (!comprovante) return res.status(404).send('Comprovante não encontrado.');

        const tiposPermitidos = new Set([
            'application/pdf',
            'image/jpeg',
            'image/png',
            'image/webp'
        ]);
        if (!tiposPermitidos.has(comprovante.mime_type)) {
            return res.status(415).send('Tipo de arquivo não permitido.');
        }

        const { data: arquivo, error: downloadError } = await supabase.storage
            .from('passaporte-documentos')
            .download(comprovante.storage_path);

        if (downloadError) throw downloadError;

        const buffer = Buffer.from(await arquivo.arrayBuffer());
        const nomeSeguro = String(comprovante.nome_arquivo || 'comprovante')
            .replace(/[^a-zA-Z0-9._-]/g, '_');

        res.setHeader('Content-Type', comprovante.mime_type);
        res.setHeader('Content-Disposition', `inline; filename="${nomeSeguro}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        return res.send(buffer);
    } catch (error) {
        console.error('Erro ao abrir comprovante pendente:', error);
        return res.status(500).send('Não foi possível abrir o comprovante.');
    }
});

app.post('/api/admin/passaporte/comprovantes-pendentes/:id/vincular', auth.verificarAdmin, async (req, res) => {
    let documentoId = null;

    try {
        const id = String(req.params.id || '');
        const formPassaporteId = String(req.body?.form_passaporte_id || '');
        const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

        if (!uuid.test(id) || !uuid.test(formPassaporteId)) {
            return res.status(400).json({ success: false, message: 'Identificador inválido.' });
        }

        const { data: comprovante, error: comprovanteError } = await supabase
            .from('form_passaporte_comprovantes_pendentes')
            .select('id, storage_path, nome_arquivo, mime_type, tamanho_bytes, recebido_em')
            .eq('id', id)
            .eq('status', 'pendente')
            .maybeSingle();

        if (comprovanteError) throw comprovanteError;
        if (!comprovante) {
            return res.status(404).json({ success: false, message: 'Comprovante pendente não encontrado.' });
        }

        const { data: pedido, error: pedidoError } = await supabase
            .from('form_passaporte')
            .select('id')
            .eq('id', formPassaporteId)
            .maybeSingle();

        if (pedidoError) throw pedidoError;
        if (!pedido) {
            return res.status(404).json({ success: false, message: 'Pedido de passaporte não encontrado.' });
        }

        const { data: documento, error: insertError } = await supabase
            .from('form_passaporte_documentos')
            .insert({
                form_passaporte_id: formPassaporteId,
                tipo: 'comprovante_pf',
                status: 'em_conferencia',
                storage_path: comprovante.storage_path,
                nome_arquivo: comprovante.nome_arquivo,
                mime_type: comprovante.mime_type,
                tamanho_bytes: comprovante.tamanho_bytes,
                recebido_em: comprovante.recebido_em
            })
            .select('id')
            .single();

        if (insertError) throw insertError;
        documentoId = documento.id;

        const { data: atualizado, error: updateError } = await supabase
            .from('form_passaporte_comprovantes_pendentes')
            .update({
                status: 'vinculado',
                form_passaporte_id: formPassaporteId,
                documento_id: documentoId,
                vinculado_em: new Date().toISOString()
            })
            .eq('id', id)
            .eq('status', 'pendente')
            .select('id')
            .maybeSingle();

        if (updateError) throw updateError;
        if (!atualizado) {
            await supabase.from('form_passaporte_documentos').delete().eq('id', documentoId);
            return res.status(409).json({ success: false, message: 'O comprovante já foi tratado por outra pessoa.' });
        }

        return res.json({ success: true, documento_id: documentoId });
    } catch (error) {
        if (documentoId) {
            await supabase.from('form_passaporte_documentos').delete().eq('id', documentoId);
        }
        console.error('Erro ao vincular comprovante:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível vincular o comprovante.' });
    }
});

app.post('/api/admin/passaporte/comprovantes-pendentes/:id/recusar', auth.verificarAdmin, async (req, res) => {
    try {
        const id = String(req.params.id || '');
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
            return res.status(400).json({ success: false, message: 'Comprovante inválido.' });
        }

        const { data, error } = await supabase
            .from('form_passaporte_comprovantes_pendentes')
            .update({ status: 'recusado' })
            .eq('id', id)
            .eq('status', 'pendente')
            .select('id')
            .maybeSingle();

        if (error) throw error;
        if (!data) {
            return res.status(404).json({ success: false, message: 'Comprovante pendente não encontrado.' });
        }

        return res.json({ success: true });
    } catch (error) {
        console.error('Erro ao recusar comprovante:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível recusar o comprovante.' });
    }
});

app.get('/api/dashboard-data', auth.verificarApiKey, async (req, res) => {
    try {
        const { data: clientes, error: clientesError } = await supabase.from('clientes').select('*').order('created_at', { ascending: false });
        if (clientesError) return res.status(500).json({ error: clientesError.message });
        const { data: pedidosPassaporte, error: passaporteError } = await supabase
            .from('form_passaporte')
            .select('id, cliente_id, nome, telefone, email, cidade, status, observacoes, created_at, updated_at')
            .order('created_at', { ascending: false });
        if (passaporteError) return res.status(500).json({ error: passaporteError.message });

        const { data: formulariosDs160, error: ds160Error } = await supabase
            .from('form_ds160')
            .select('id, cliente_id, status');
        if (ds160Error) return res.status(500).json({ error: ds160Error.message });
                const { data: etapas, error: etapasError } = await supabase
            .from('etapas_processo')
            .select('cliente_id, cliente_telefone, etapa_atual, data_atualizacao, dados_casv, dados_entrevista');
        if (etapasError) return res.status(500).json({ error: etapasError.message });
        const { data: faltasCasv, error: faltasError } = await supabase
            .from('ds160_faltas_casv')
            .select('id_cliente, casv_agendado_em, confirmado_em');
        if (faltasError) return res.status(500).json({ error: faltasError.message });

        const faltasMap = new Map((faltasCasv || []).map(f => [
            `${f.id_cliente}:${new Date(f.casv_agendado_em).getTime()}`,
            { confirmado_em: f.confirmado_em, casv_agendado_em: f.casv_agendado_em }
        ]));
        const etapasMap = {};
        if (etapas) etapas.forEach(e => {
            const chave = e.cliente_telefone || e.cliente_id;  // usa telefone como chave principal
            if (!chave) return;
            etapasMap[chave] = {
                etapa_atual: e.etapa_atual,
                data_atualizacao: e.data_atualizacao,
                dados_casv: e.dados_casv || null,
                dados_entrevista: e.dados_entrevista || null
            };
        });


            const clientesComEtapas = clientes.map(c => {
            const etapa = etapasMap[c.telefone] || etapasMap[c.id];
            const casvAgendadoEm = interpretarDataHoraCasv(etapa?.dados_casv);
            const faltaCasv = casvAgendadoEm
                ? faltasMap.get(`${c.id}:${casvAgendadoEm.getTime()}`) || null
                : null;
            return {
                ...c,
                etapa_atual: etapa?.etapa_atual || 'Não definida',
                data_atualizacao: etapa?.data_atualizacao || c.created_at,
                dados_casv: etapa?.dados_casv || null,
                dados_entrevista: etapa?.dados_entrevista || null,
                falta_casv_confirmada: !!faltaCasv,
                falta_casv_confirmado_em: faltaCasv?.confirmado_em || null
            };
        });

        const hoje = new Date().toISOString().split('T')[0];
        const novosHoje = clientes.filter(c => c.created_at?.startsWith(hoje)).length;
        const onboardingCompletos = clientes.filter(c => c.onboarding_completo === true).length;
        res.json({
            totalClientes: clientes.length,
            novosHoje,
            onboardingCompletos,
            clientes: clientesComEtapas,
            pedidosPassaporte: pedidosPassaporte || [],
            formulariosDs160: formulariosDs160 || []
        });
    } catch (error) { res.status(500).json({ error: error.message }); }
});


// Links assinados para pedidos públicos de treinamento.
// A chave é derivada do SESSION_SECRET, sem exigir nova variável no Railway.
function assinarTokenTreinamento(claims) {
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const signingKey = crypto.createHmac('sha256', sessionSecret)
        .update('getvisa:training-link:v1')
        .digest();
    const signature = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
    return `${payload}.${signature}`;
}

function verificarTokenTreinamento(token) {
    if (typeof token !== 'string' || token.length > 2048) return null;
    const partes = token.split('.');
    if (partes.length !== 2) return null;
    const [payload, signature] = partes;
    const signingKey = crypto.createHmac('sha256', sessionSecret)
        .update('getvisa:training-link:v1')
        .digest();
    const esperada = crypto.createHmac('sha256', signingKey).update(payload).digest();
    let recebida;
    try { recebida = Buffer.from(signature, 'base64url'); } catch { return null; }
    if (recebida.length !== esperada.length || !crypto.timingSafeEqual(recebida, esperada)) return null;
    try {
        const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (claims.v !== 1 || typeof claims.sub !== 'string' || !/^[0-9a-f-]{36}$/i.test(claims.sub)) return null;
        if (!Number.isInteger(claims.exp) || claims.exp <= Math.floor(Date.now() / 1000)) return null;
        if (typeof claims.jti !== 'string' || !/^[0-9a-f]{32}$/i.test(claims.jti)) return null;
        return claims;
    } catch {
        return null;
    }
}

// Emite o link apenas para equipe autenticada. O navegador compõe a URL absoluta
// com a origem do ambiente em que o painel está aberto (staging ou produção).
app.post('/api/admin/treinamento-link', auth.verificarAdmin, async (req, res) => {
    try {
        const clienteId = String(req.body?.cliente_id || '');
        if (!/^[0-9a-f-]{36}$/i.test(clienteId)) {
            return res.status(400).json({ success: false, message: 'Cliente inválido.' });
        }
        const { data: cliente, error } = await supabase
            .from('clientes')
            .select('id')
            .eq('id', clienteId)
            .maybeSingle();
        if (error) throw error;
        if (!cliente) return res.status(404).json({ success: false, message: 'Cliente não encontrado.' });

        const now = Math.floor(Date.now() / 1000);
        const token = assinarTokenTreinamento({
            v: 1,
            sub: cliente.id,
            iat: now,
            exp: now + 7 * 24 * 60 * 60,
            jti: crypto.randomBytes(16).toString('hex')
        });
        return res.json({ success: true, path: `/agendar-treinamento?token=${encodeURIComponent(token)}` });
    } catch (error) {
        console.error('Erro ao gerar link de treinamento:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível gerar o link.' });
    }
});

// Aprovar/rejeitar somente pedidos ainda pendentes; esta rota exige sessão de equipe.
app.patch('/api/admin/agendamentos/:id/aprovacao', auth.verificarAdmin, async (req, res) => {
    try {
        const { id } = req.params;
        const decisao = req.body?.status_aprovacao;
        if (!['aprovado', 'rejeitado'].includes(decisao)) {
            return res.status(400).json({ success: false, message: 'Decisão inválida.' });
        }

        const { data: agendamento, error: buscaError } = await supabase
            .from('agendamentos')
            .select('id, cliente_id, atividade, data_agendamento, hora_agendamento, local_agendamento, status_aprovacao')
            .eq('id', id)
            .maybeSingle();
        if (buscaError) throw buscaError;
        if (!agendamento) return res.status(404).json({ success: false, message: 'Agendamento não encontrado.' });
        if (agendamento.status_aprovacao !== 'pendente') {
            return res.status(409).json({ success: false, message: 'Este pedido já foi analisado.' });
        }
        if (agendamento.atividade !== 'Treinamento') {
            return res.status(400).json({ success: false, message: 'Este pedido não é um treinamento.' });
        }

        const { data: atualizado, error: updateError } = await supabase
            .from('agendamentos')
            .update({ status_aprovacao: decisao, updated_at: new Date().toISOString() })
            .eq('id', id)
            .eq('status_aprovacao', 'pendente')
            .select('id, cliente_id, status_aprovacao')
            .maybeSingle();
        if (updateError) throw updateError;
        if (!atualizado) return res.status(409).json({ success: false, message: 'Este pedido já foi analisado.' });

        if (decisao === 'aprovado') {
            const { data: cliente, error: clienteError } = await supabase
                .from('clientes')
                .select('telefone, nome')
                .eq('id', agendamento.cliente_id)
                .maybeSingle();
            if (clienteError || !cliente?.telefone) {
                await supabase.from('agendamentos').update({ status_aprovacao: 'pendente' }).eq('id', id).eq('status_aprovacao', 'aprovado');
                throw clienteError || new Error('Telefone do cliente indisponível.');
            }
            const resultadoStatus = await atualizarStatusCliente(cliente.telefone, 'treinamento_agendado', {}, { enviarNotificacao: false });
            if (!resultadoStatus?.success) {
                await supabase.from('agendamentos').update({ status_aprovacao: 'pendente' }).eq('id', id).eq('status_aprovacao', 'aprovado');
                throw new Error('Não foi possível atualizar a etapa do cliente; o pedido voltou para pendente.');
            }

            const [ano, mes, dia] = String(agendamento.data_agendamento || '').slice(0, 10).split('-');
            const dataFormatada = ano && mes && dia ? `${dia}/${mes}/${ano}` : 'data a confirmar';
            const horaFormatada = String(agendamento.hora_agendamento || '').slice(0, 5) || 'horário a confirmar';
            const mensagem = `🎯 Olá ${cliente.nome || 'Cliente'}! Seu treinamento foi confirmado pela equipe GetVisa.\n\n📅 Data: ${dataFormatada}\n🕒 Horário: ${horaFormatada}\n📍 Modalidade: ${agendamento.local_agendamento || 'a confirmar'}\n\nEstamos com você nessa preparação!`;
            var notificacaoEnviada = await enviarWhatsApp(cliente.telefone, mensagem, true);
        }

        return res.json({
            success: true,
            message: decisao === 'aprovado'
                ? (notificacaoEnviada ? 'Pedido aprovado e cliente notificado por WhatsApp.' : 'Pedido aprovado e etapa atualizada, mas o WhatsApp não foi enviado. Avise o cliente manualmente.')
                : 'Pedido rejeitado.',
            data: atualizado
        });
    } catch (error) {
        console.error('Erro ao analisar pedido de treinamento:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível concluir a análise do pedido.' });
    }
});

// Formulário público: identidade do cliente vem exclusivamente do token assinado.
app.post('/api/agendar-treinamento-publico', limitarPedidoTreinamento, async (req, res) => {
    try {
        const claims = verificarTokenTreinamento(req.body?.token);
        if (!claims) return res.status(401).json({ success: false, message: 'Link inválido ou expirado. Solicite um novo link à equipe.' });

        const { tipo, data, horario } = req.body || {};
        const tiposValidos = ['Online', 'Presencial'];
        const horariosValidos = ['08:00', '09:00', '10:00', '11:00', '14:00', '15:00', '16:00', '17:00'];
        const dataValida = typeof data === 'string'
            && /^\d{4}-\d{2}-\d{2}$/.test(data)
            && !Number.isNaN(Date.parse(`${data}T00:00:00Z`))
            && new Date(`${data}T00:00:00Z`).toISOString().slice(0, 10) === data;
        const partesAgoraSP = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Sao_Paulo',
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
        const hojeSP = `${partesAgoraSP.year}-${partesAgoraSP.month}-${partesAgoraSP.day}`;
        const horarioAgoraSP = `${partesAgoraSP.hour}:${partesAgoraSP.minute}`;
        const dataHoraPassada = dataValida && horariosValidos.includes(horario)
            && `${data}T${horario}` <= `${hojeSP}T${horarioAgoraSP}`;
        if (!tiposValidos.includes(tipo) || !dataValida || data < hojeSP || dataHoraPassada || !horariosValidos.includes(horario)) {
            return res.status(400).json({ success: false, message: 'Escolha um tipo válido e uma data e horário futuros para o treinamento.' });
        }

        const tokenMarker = `[LINKREF:${claims.jti}]`;
        const jti = claims.jti;
        const agendamentoId = `${jti.slice(0, 8)}-${jti.slice(8, 12)}-${jti.slice(12, 16)}-${jti.slice(16, 20)}-${jti.slice(20)}`;
        const { data: tokenUsado, error: tokenError } = await supabase
            .from('agendamentos')
            .select('id')
            .like('observacoes', `%${tokenMarker}%`)
            .limit(1)
            .maybeSingle();
        if (tokenError) throw tokenError;
        if (tokenUsado) return res.status(409).json({ success: false, message: 'Este link já foi utilizado. Aguarde a equipe ou solicite um novo link.' });

        const { data: pendente, error: pendenteError } = await supabase
            .from('agendamentos')
            .select('id')
            .eq('cliente_id', claims.sub)
            .eq('atividade', 'Treinamento')
            .eq('status_aprovacao', 'pendente')
            .limit(1)
            .maybeSingle();
        if (pendenteError) throw pendenteError;
        if (pendente) return res.status(409).json({ success: false, message: 'Já existe um pedido de treinamento aguardando análise.' });

        const { data: cliente, error: clienteError } = await supabase
            .from('clientes')
            .select('id')
            .eq('id', claims.sub)
            .maybeSingle();
        if (clienteError) throw clienteError;
        if (!cliente) return res.status(404).json({ success: false, message: 'Cliente não encontrado.' });

        const { data: pedido, error: insertError } = await supabase
            .from('agendamentos')
            .insert([{
                id: agendamentoId,
                cliente_id: cliente.id,
                atividade: 'Treinamento',
                data_agendamento: data,
                hora_agendamento: horario,
                local_agendamento: tipo,
                observacoes: `Pedido público de treinamento. Tipo: ${tipo}. ${tokenMarker}`,
                concluido: false,
                status_aprovacao: 'pendente'
            }])
            .select('id, atividade, data_agendamento, hora_agendamento, local_agendamento, status_aprovacao')
            .single();
        if (insertError?.code === '23505') {
            return res.status(409).json({ success: false, message: 'Este link já foi utilizado. Aguarde a equipe ou solicite um novo link.' });
        }
        if (insertError) throw insertError;

        return res.json({ success: true, message: 'Solicitação recebida e aguardando confirmação da equipe.', data: pedido });
    } catch (error) {
        console.error('Erro ao receber pedido público de treinamento:', error);
        return res.status(500).json({ success: false, message: 'Não foi possível registrar o pedido. Tente novamente mais tarde.' });
    }
});

app.post('/api/agendar-treinamento', auth.verificarApiKey, async (req, res) => {
    try {
        const { cliente_id, cliente_telefone, entrevista_id, tipo, data, horario } = req.body;
        
        // Validação básica: precisa de data e horário, e de um dos dois identificadores
        if ((!cliente_id && !cliente_telefone) || !data || !horario) {
            return res.status(400).json({ success: false, message: 'Dados incompletos' });
        }

        let cliente = null;
        let clienteError = null;

        // Busca o cliente pelo ID (UUID) OU pelo telefone
        if (cliente_id) {
            const { data: c1, error: e1 } = await supabase
                .from('clientes')
                .select('id, telefone, nome')
                .eq('id', cliente_id)
                .maybeSingle();
            cliente = c1;
            clienteError = e1;
        } else if (cliente_telefone) {
            const { data: c2, error: e2 } = await supabase
                .from('clientes')
                .select('id, telefone, nome')
                .eq('telefone', cliente_telefone)
                .maybeSingle();
            cliente = c2;
            clienteError = e2;
        }

        if (clienteError || !cliente) {
            return res.status(404).json({ success: false, message: 'Cliente não encontrado' });
        }
        
        const novoAgendamento = { 
            cliente_id: cliente.id, // Usa o ID correto extraído do banco
            atividade: 'Treinamento', 
            data_agendamento: data, 
            hora_agendamento: horario, 
            local_agendamento: tipo, 
            observacoes: `Treinamento para entrevista. Tipo: ${tipo}. Entrevista ID: ${entrevista_id || 'N/A'}`, 
            concluido: false,
            status_aprovacao: 'aprovado'
        };
        
        const { data: agendamento, error } = await supabase
            .from('agendamentos')
            .insert([novoAgendamento])
            .select()
            .single();
            
        if (error) return res.status(500).json({ success: false, message: error.message });
        
        // 🆕 Avança a etapa/status pro 'treinamento_agendado'
        try {
            await atualizarStatusCliente(cliente.telefone, 'treinamento_agendado', {});
            console.log(`✅ Cliente ${cliente.telefone} avançou pra treinamento_agendado`);
        } catch (e) {
            console.warn('⚠️ Erro ao avançar etapa (continua):', e.message);
        }
        
        // 🆕 Notifica cliente via bot (usa mensagem do enviarNotificacaoEtapa)
        try {
            await enviarNotificacaoEtapa(cliente.telefone, 'treinamento_agendado', { nome: cliente?.nome || 'Cliente' });
        } catch (e) {
            console.warn('⚠️ Erro ao notificar (continua):', e.message);
        }
        
        res.json({ success: true, message: 'Treinamento agendado com sucesso!', data: agendamento });
    } catch (error) { 
        res.status(500).json({ success: false, message: error.message }); 
    }
});

// ============================================================
// ⚠️ DESATIVADO em 15/09/2026 — Código morto
// Motivo: as rotas /api/submit-ds160, /api/buscar/:telefone e /api/test
// já são cobertas (ou não são usadas) pelo server.js.
// O handler /submit-ds160 aqui duplicava o do server.js:1924, mas nunca
// era chamado (Express usa o primeiro registrado).
// Para reativar: descomentar as 2 linhas abaixo.
// ============================================================
// try {
//     const ds160Routes = require('./routes/ds160Routes');
//     app.use('/api', ds160Routes);
// } catch (e) {}
try {
    const agendamentoRoutes = require('./routes/agendamentoRoutes');
    app.use('/api/admin/agendamentos', auth.verificarApiKey, agendamentoRoutes);
} catch (e) {}
try {
    const webhookRoutes = require('./routes/webhookRoutesNew');
    app.use('/api/webhook', webhookRoutes);
} catch (e) {
    app.post('/api/webhook', (req, res) => res.status(200).send('OK'));
}

// ============================================================
// FOLLOW-UP AUTOMÁTICO DE LEADS
// 3 tentativas: 24h, 48h, 72h após cadastro
// Para quando: cliente responde OU preenche DS-160
// ============================================================
async function processarFollowupLeads() {
    console.log('📬 Iniciando follow-up automático de leads...');
    
    try {
        // Busca candidatos: leads completos, sem form, sem flag parar
        const { data: leads, error } = await supabase
            .from('clientes')
            .select('id, nome, telefone, email, created_at, followup_1_em, followup_2_em, followup_3_em')
            .eq('tipo_contato', 'lead')
            .eq('followup_parar', false)
            .not('nome', 'is', null)
            .not('email', 'is', null)
            .lt('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
        
        if (error) {
            console.error('❌ Erro ao buscar leads:', error);
            return;
        }
        
        if (!leads || leads.length === 0) {
            console.log('✅ Nenhum lead pendente de follow-up.');
            return;
        }
        
        console.log(`📋 ${leads.length} leads para verificar`);
        
        const agora = Date.now();
        const HORA = 60 * 60 * 1000;
        
        for (const lead of leads) {
            try {
                // Verifica se já preencheu o form (se sim, para)
                const { data: form } = await supabase
                    .from('form_ds160')
                    .select('id')
                    .eq('id_cliente', lead.id)
                    .maybeSingle();
                
                if (form) {
                    await supabase.from('clientes')
                        .update({ followup_parar: true })
                        .eq('id', lead.id);
                    console.log(`✅ ${lead.nome} já preencheu DS-160 — follow-up cancelado`);
                    continue;
                }
                
                const criado = new Date(lead.created_at).getTime();
                const horasDesdeCadastro = (agora - criado) / HORA;
                const primeiroNome = (lead.nome || 'Cliente').split(' ')[0];
                
                let mensagem = null;
                let qualFollowup = null;
                
                // Follow-up #1 — 24h+
                if (horasDesdeCadastro >= 24 && !lead.followup_1_em) {
                    mensagem = `Oi ${primeiroNome}! Como vai? 😊\n\n` +
                        `Notei que você começou seu cadastro com a gente mas não recebi seu formulário DS-160 ainda.\n\n` +
                        `Tá tudo bem? Teve alguma dificuldade? Ficou com alguma pergunta pendente?\n\n` +
                        `Se quiser, posso te acompanhar no preenchimento — é rapidinho e garanto que sai tudo certinho ✨\n\n` +
                        `📋 Link: https://app.getvisa.com.br/formulario-ds160`;
                    qualFollowup = 1;
                }
                // Follow-up #2 — 48h+
                else if (horasDesdeCadastro >= 48 && !lead.followup_2_em) {
                    mensagem = `Oi ${primeiroNome}!\n\n` +
                        `Passando aqui pra saber se você ainda tem interesse no seu visto americano 🇺🇸\n\n` +
                        `Se quiser ajuda pra preencher, é só responder:\n` +
                        `👉 AJUDA\n\n` +
                        `Se preferir o link direto pra preencher sozinho(a):\n` +
                        `👉 https://app.getvisa.com.br/formulario-ds160\n\n` +
                        `Qualquer coisa, estamos por aqui! 😊`;
                    qualFollowup = 2;
                }
                // Follow-up #3 — 72h+ (último)
                else if (horasDesdeCadastro >= 72 && !lead.followup_3_em) {
                    mensagem = `Oi ${primeiroNome}, tudo bem?\n\n` +
                        `Esse é meu último contato sobre o formulário do seu visto. 😊\n\n` +
                        `Se ainda tiver interesse, é só responder por aqui — estamos prontos pra te ajudar!\n\n` +
                        `Caso contrário, sem problemas. Fica à vontade pra voltar quando quiser. 🙌`;
                    qualFollowup = 3;
                }
                
                                if (mensagem) {
                    await enviarWhatsApp(lead.telefone, mensagem, true);

                    // Monta objeto explícito (evita problema de computed property no Supabase JS)
                    const agora = new Date().toISOString();
                    const updateObj = { updated_at: agora };
                    
                    if (qualFollowup === 1) updateObj.followup_1_em = agora;
                    if (qualFollowup === 2) updateObj.followup_2_em = agora;
                    if (qualFollowup === 3) updateObj.followup_3_em = agora;

                    const { error: updateErr } = await supabase
                        .from('clientes')
                        .update(updateObj)
                        .eq('id', lead.id);

                    if (updateErr) {
                        console.error(`❌ Erro ao marcar followup_${qualFollowup} para ${lead.telefone}:`, updateErr);
                    } else {
                        console.log(`✅ Follow-up #${qualFollowup} enviado e registrado para ${lead.nome}`);
                    }
                }
            } catch (err) {
                console.error(`❌ Erro no follow-up de ${lead.telefone}:`, err);
            }
        }
        
        console.log('✅ Follow-up concluído.');
    } catch (error) {
        console.error('❌ Erro no cron de follow-up:', error);
    }
}

// ============================================================
// 13. CRON JOB E LIMPEZA DE ESTADO
// ============================================================
// Follow-up automático de leads — roda a cada 6h
cron.schedule('0 */6 * * *', () => {
    console.log('⏰ Cron follow-up de leads executado');
    processarFollowupLeads();
});

// Watchdog — checks leves a cada 30 min
cron.schedule('*/30 * * * *', () => {
    console.log('🐕 Watchdog: checando saúde do sistema...');
    watchdogHealth();
    watchdogZapi();
});

// Cron job para lembretes (agora funcional)
const lembretesEnviadosHoje = new Set();
let dataUltimaLimpezaLembretes = new Date().toDateString();

cron.schedule('*/5 * * * *', async () => {
    try {
        const agora = new Date();
        // Ajusta para o fuso do Brasil (UTC-3)
        const horaBrasil = new Date(agora.getTime() - (3 * 60 * 60 * 1000));
        
        // Limpa o cache de lembretes se mudou o dia
        if (dataUltimaLimpezaLembretes !== horaBrasil.toDateString()) {
            lembretesEnviadosHoje.clear();
            dataUltimaLimpezaLembretes = horaBrasil.toDateString();
        }

        // Roda apenas na hora definida (MUDE PARA A HORA ATUAL PARA TESTAR)
        if (horaBrasil.getHours() !== 7) return; 

        console.log('⏰ Cron job executado (lembretes) - Checando agendamentos de amanhã e depois de amanhã...');

        // Calcula datas alvo
        const dataAmanha = new Date(horaBrasil);
        dataAmanha.setDate(dataAmanha.getDate() + 1);
        const strAmanha = dataAmanha.toISOString().split('T')[0];

        const dataDoisDias = new Date(horaBrasil);
        dataDoisDias.setDate(dataDoisDias.getDate() + 2);
        const strDoisDias = dataDoisDias.toISOString().split('T')[0];

        // Busca no banco
        const { data: agendamentos, error } = await supabase
            .from('agendamentos')
            .select(`
                id, atividade, data_agendamento, hora_agendamento, local_agendamento,
                clientes (nome, telefone, silenciar_bot, tipo_contato)
            `)
            .in('data_agendamento', [strAmanha, strDoisDias]);

        if (error) throw error;
        if (!agendamentos || agendamentos.length === 0) return;

                for (const ag of agendamentos) {
            const cliente = ag.clientes;
            if (!cliente || !cliente.telefone) continue;
            
            // Respeita o silenciamento do bot
            if (cliente.silenciar_bot === true || cliente.tipo_contato === 'contato_pessoal') {
                continue;
            }

            // Evita mandar o mesmo lembrete duas vezes no mesmo dia
            const chaveCache = `${ag.id}-${horaBrasil.toISOString().split('T')[0]}`;
            if (lembretesEnviadosHoje.has(chaveCache)) continue;
            lembretesEnviadosHoje.add(chaveCache);

            const isAmanha = ag.data_agendamento === strAmanha;
            const quando = isAmanha ? 'amanhã' : 'em 2 dias';
            const dataFormatada = ag.data_agendamento.split('-').reverse().join('/');
            const atividadeLower = ag.atividade.toLowerCase();

            // 🆕 Personaliza o checklist baseado no tipo de agendamento
            let checklist = '';
            if (atividadeLower.includes('treinamento')) {
                checklist = `• Esteja em um local tranquilo e silencioso\n• Tenha seu passaporte e DS-160 em mãos (para tirar dúvidas)\n• Anote suas perguntas`;
            } else if (atividadeLower.includes('casv')) {
                checklist = `• Passaporte original\n• Página de confirmação impressa (DS-160)\n• Chegue com 30 min de antecedência`;
            } else if (atividadeLower.includes('entrevista')) {
                checklist = `• Passaporte original\n• Página de confirmação impressa\n• Chegue com 30 min de antecedência`;
            } else {
                checklist = `• Documento de identificação`;
            }

            // Define o ícone da atividade
            let iconeAtividade = '📌';
            if (atividadeLower.includes('treinamento')) iconeAtividade = '🎯';
            if (atividadeLower.includes('casv')) iconeAtividade = '🏢';
            if (atividadeLower.includes('entrevista')) iconeAtividade = '🎤';

            let mensagem = `⏰ *LEMBRETE DE AGENDAMENTO - GETVISA*\n\nOlá *${cliente.nome.split(' ')[0]}*!\n\n`;
            mensagem += `Passando para lembrar do seu compromisso *${quando}*:\n\n`;
            mensagem += `${iconeAtividade} *${ag.atividade}*\n`;
            mensagem += `📅 Data: *${dataFormatada}*\n`;
            mensagem += `⏰ Hora: *${ag.hora_agendamento.substring(0, 5)}*\n`;
            mensagem += `📍 Local: ${ag.local_agendamento}\n\n`;
            mensagem += `⚠️ *Não esqueça:*\n${checklist}\n\n`;
            mensagem += `Boa sorte! Estamos com você. ✈️`;
            
            await enviarWhatsApp(cliente.telefone, mensagem);
            console.log(`✅ Lembrete enviado para ${cliente.telefone} (${ag.atividade} - ${dataFormatada})`);
        }
    } catch (err) {
        console.error('❌ Erro no cron de lembretes:', err);
    }
});

// 🔥 Limpeza automática de estados inativos (timeout de 5 minutos)
// Remove estados de triagem/submenu quando o usuário fica inativo por mais de 5 minutos
setInterval(() => {
    const now = Date.now();
    const timeout = 5 * 60 * 1000; // 5 minutos em milissegundos
    let removidos = 0;

    for (const [phone, data] of userState.entries()) {
        if (data.lastActivity && (now - data.lastActivity) > timeout) {
            userState.delete(phone);
            removidos++;
        }
    }

    if (removidos > 0) {
        console.log(`🧹 Limpeza automática: ${removidos} estado(s) removido(s) por inatividade.`);
    }
}, 60 * 1000); // Verifica a cada minuto


// ============================================================
// 14. INICIALIZAÇÃO
// ============================================================
app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n🚀 Servidor rodando na porta ${PORT}`);
    console.log(`🔗 Webhook: http://localhost:${PORT}/api/webhook/zapi`);
    console.log(`📱 Z-API configurada: ${process.env.ZAPI_TOKEN && (process.env.ZAPI_INSTANCE || process.env.ZAPI_CLIENT_TOKEN) ? '✅ Sim' : '❌ Não'}`);
    console.log(`🔑 ADMIN_API_KEY configurada: ${process.env.ADMIN_API_KEY ? '✅ Sim' : '❌ Não'}`);
    console.log('⏰ Cron job de lembretes agendado.');
});

module.exports = { userState, processarMensagem, limparTelefone, enviarWhatsApp, detectarIntencao, gerarRespostaBot, getSubmenu, getRespostaSubmenu, supabase, ETAPAS };