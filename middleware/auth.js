// middleware/auth.js - Autenticação administrativa por sessão
const crypto = require('crypto');

const ADMIN_API_KEY = process.env.ADMIN_API_KEY;

if (!ADMIN_API_KEY || ADMIN_API_KEY.length < 32) {
    console.error('ADMIN_API_KEY ausente ou menor que 32 caracteres. Encerrando.');
    process.exit(1);
}

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@getvisa.com.br';
const ADMIN_PHONE = process.env.ADMIN_PHONE || '5521974601812';

function chaveValida(chaveRecebida) {
    if (typeof chaveRecebida !== 'string') return false;

    const recebida = Buffer.from(chaveRecebida);
    const configurada = Buffer.from(ADMIN_API_KEY);

    if (recebida.length !== configurada.length) return false;

    return crypto.timingSafeEqual(recebida, configurada);
}

function sessaoAdminValida(req) {
    return Boolean(
        req.session &&
        req.session.admin &&
        req.session.admin.authenticated === true
    );
}

// Protege páginas administrativas.
function verificarAdmin(req, res, next) {
    if (sessaoAdminValida(req)) {
        req.admin = req.session.admin;
        return next();
    }

    const requisicaoDeApi =
        req.path.startsWith('/api/') ||
        req.xhr ||
        req.accepts(['html', 'json']) === 'json';

    if (requisicaoDeApi) {
        return res.status(401).json({
            success: false,
            message: 'Sessão expirada. Faça login novamente.',
            redirect: '/login'
        });
    }

    return res.redirect('/login');
}

// Protege APIs: aceita sessão ou chave somente em header.
function verificarApiKey(req, res, next) {
    if (sessaoAdminValida(req)) {
        return next();
    }

    const authorization = req.get('authorization') || '';
    const bearer = authorization.match(/^Bearer\s+(.+)$/i);
    const chaveRecebida = req.get('x-api-key') || (bearer && bearer[1]);

    if (!chaveRecebida) {
        return res.status(401).json({
            success: false,
            message: 'Autenticação necessária.'
        });
    }

    if (!chaveValida(chaveRecebida)) {
        return res.status(403).json({
            success: false,
            message: 'Credencial inválida.'
        });
    }

    return next();
}

// Registra acessos sem gravar parâmetros da URL nos logs.
function logAcesso(req, res, next) {
    const inicio = Date.now();
    

    res.on('finish', () => {
        const duracao = Date.now() - inicio;
        console.log(`${req.method} - ${res.statusCode} - ${duracao}ms`);
    });

    next();
}

// Atualiza a atividade da sessão administrativa.
function renovarSessao(req, res, next) {
    if (sessaoAdminValida(req)) {
        req.session.admin.lastActivity = new Date().toISOString();
        req.session.touch();
    }

    next();
}

module.exports = {
    verificarApiKey,
    verificarAdmin,
    logAcesso,
    renovarSessao,
    ADMIN_API_KEY,
    ADMIN_EMAIL,
    ADMIN_PHONE
};