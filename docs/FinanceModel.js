// ============================================================
// MODEL — dados, regras de negócio e persistência (localStorage)
// ============================================================

const STORAGE_KEY = 'pai_controle'; // mesma chave de sempre: os dados antigos continuam valendo
const MAX_IMAGENS = 5;              // limite de imagens da galeria
const MAX_PARCELAS = 600;           // limite de parcelas de um mesmo parcelamento

const pad = n => String(n).padStart(2, '0');
const DATA_VALIDA = /^\d{4}-\d{2}-\d{2}$/;                               // AAAA-MM-DD
const IMAGEM_VALIDA = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const ID_VALIDO = /^[a-z0-9]{1,40}$/i;

// Personalização: tudo o que cada pessoa pode ajustar no site
function configPadrao() {
  return {
    titulo: 'Controle Financeiro',
    subtitulo: 'Controle de diárias, entradas e saídas.',
    diaria: 50,     // valor de cada dia trabalhado (em reais)
    imagens: []     // imagens escolhidas pela pessoa (ficam guardadas só no navegador)
  };
}

function estadoPadrao() {
  return { diasAntigos: 0, datas: [], transacoes: [], parcelamentos: [], config: configPadrao() };
}

// Texto limpo: se não for texto, devolve o valor padrão; senão tira espaços das pontas e corta no tamanho máximo
function limparTexto(valor, padrao, max) {
  if (typeof valor !== 'string') return padrao;
  return valor.trim().slice(0, max);
}

// Valor da diária: precisa ser um número entre 0 e 1.000.000, com no máximo 2 casas decimais
function limparDiaria(valor, padrao) {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0 || valor > 1000000) return padrao;
  return Math.round(valor * 100) / 100;
}

// Identificador único para cada parcelamento
function novoId() {
  return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// Data e hora de agora, no formato usado no histórico (ex.: 16/12/2026 14:30)
function dataHoraAgora() {
  const agora = new Date();
  return agora.toLocaleDateString('pt-BR') + ' ' +
    agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

// Confere e arruma um parcelamento. Devolve null se estiver inválido.
//   total = número de parcelas (null = sem limite); pagas = números das parcelas já pagas
function limparParcelamento(p) {
  if (!p || typeof p !== 'object') return null;
  if (typeof p.id !== 'string' || !ID_VALIDO.test(p.id)) return null;
  if (typeof p.valor !== 'number' || !Number.isFinite(p.valor) || p.valor <= 0 || p.valor > 1000000000) return null;
  const total = (Number.isInteger(p.total) && p.total >= 1 && p.total <= MAX_PARCELAS) ? p.total : null;
  const pagas = Array.isArray(p.pagas)
    ? [...new Set(p.pagas.filter(n => Number.isInteger(n) && n >= 1 && (total === null || n <= total)))].sort((a, b) => a - b)
    : [];
  return {
    id: p.id,
    nome: limparTexto(p.nome, 'Parcela', 40) || 'Parcela',
    valor: Math.round(p.valor * 100) / 100,
    total,
    pagas
  };
}

// Lê o localStorage com segurança: se estiver vazio, corrompido ou bloqueado, começa do zero
// em vez de quebrar a página inteira.
function carregarEstado() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!s || typeof s !== 'object') return estadoPadrao();

    // Versão antiga guardava só um contador chamado "dias" (botão +1 dia).
    // Ele vira "diasAntigos" e continua somando no total, então nenhum dia se perde.
    const antigos = Math.floor(Number(s.diasAntigos ?? s.dias ?? 0));

    // Só aceita datas no formato certo, sem repetidas, em ordem
    const datas = Array.isArray(s.datas)
      ? [...new Set(s.datas.filter(d => typeof d === 'string' && DATA_VALIDA.test(d)))].sort()
      : [];

    const transacoes = Array.isArray(s.transacoes)
      ? s.transacoes.filter(t => t && (t.tipo === 'entrada' || t.tipo === 'saida') && Number.isFinite(t.valor))
      : [];

    // Dados antigos não têm "parcelamentos": nesse caso começa sem nenhum
    const parcelamentos = Array.isArray(s.parcelamentos)
      ? s.parcelamentos.map(limparParcelamento).filter(Boolean)
          .filter((p, i, todos) => todos.findIndex(q => q.id === p.id) === i)
      : [];

    // Dados antigos não têm "config": nesse caso entram os valores padrão
    // (a diária continua R$ 50, então o saldo de quem já usava não muda).
    const padrao = configPadrao();
    const c = (s.config && typeof s.config === 'object') ? s.config : {};
    const config = {
      titulo: limparTexto(c.titulo, padrao.titulo, 40) || padrao.titulo,
      subtitulo: limparTexto(c.subtitulo, padrao.subtitulo, 80),
      diaria: limparDiaria(c.diaria, padrao.diaria),
      imagens: Array.isArray(c.imagens)
        ? c.imagens.filter(i => typeof i === 'string' && IMAGEM_VALIDA.test(i)).slice(0, MAX_IMAGENS)
        : []
    };

    return { diasAntigos: antigos > 0 ? antigos : 0, datas, transacoes, parcelamentos, config };
  } catch (e) {
    return estadoPadrao();
  }
}

const FinanceModel = {

  state: carregarEstado(),

  // Salva no navegador. Retorna false se não conseguiu (ex.: armazenamento bloqueado ou cheio)
  salvar() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      return true;
    } catch (e) {
      return false;
    }
  },

  // ---------- Personalização ----------

  getConfig() { return this.state.config; },

  getDiaria() { return this.state.config.diaria; },

  // Atualiza título, subtítulo e/ou diária. Valores inválidos são ignorados (fica o valor anterior).
  // Retorna false se não conseguiu salvar no navegador.
  atualizarConfig(novo) {
    const c = this.state.config;
    if ('titulo' in novo) c.titulo = limparTexto(novo.titulo, c.titulo, 40) || configPadrao().titulo;
    if ('subtitulo' in novo) c.subtitulo = limparTexto(novo.subtitulo, c.subtitulo, 80);
    if ('diaria' in novo) c.diaria = limparDiaria(novo.diaria, c.diaria);
    return this.salvar();
  },

  getImagens() { return this.state.config.imagens; },

  // Retorna 'ok', 'limite' (já tem o máximo), 'invalida' ou 'cheio' (sem espaço no navegador)
  adicionarImagem(dataUrl) {
    const imagens = this.state.config.imagens;
    if (imagens.length >= MAX_IMAGENS) return 'limite';
    if (typeof dataUrl !== 'string' || !IMAGEM_VALIDA.test(dataUrl)) return 'invalida';
    imagens.push(dataUrl);
    if (!this.salvar()) {
      imagens.pop();
      return 'cheio';
    }
    return 'ok';
  },

  removerImagem(index) {
    this.state.config.imagens.splice(index, 1);
    this.salvar();
  },

  // ---------- Datas (sempre no fuso local, formato AAAA-MM-DD) ----------

  // mes vai de 0 (janeiro) a 11 (dezembro), igual ao JavaScript
  iso(ano, mes, dia) { return `${ano}-${pad(mes + 1)}-${pad(dia)}`; },

  hojeISO() {
    const d = new Date();
    return this.iso(d.getFullYear(), d.getMonth(), d.getDate());
  },

  // ---------- Calendário: dias trabalhados ----------

  getDatas() { return this.state.datas; },

  temDia(iso) { return this.state.datas.includes(iso); },

  // Clicou num dia: marca se estava livre, desmarca se já estava marcado.
  // Retorna true se o dia ficou marcado, false se foi desmarcado (ou se a data era inválida).
  alternarDia(iso) {
    if (!DATA_VALIDA.test(iso)) return false;
    const i = this.state.datas.indexOf(iso);
    let marcado;
    if (i === -1) {
      this.state.datas.push(iso);
      this.state.datas.sort();
      marcado = true;
    } else {
      this.state.datas.splice(i, 1);
      marcado = false;
    }
    this.salvar();
    return marcado;
  },

  // Quantos dias foram trabalhados num mês (mes de 0 a 11)
  diasNoMes(ano, mes) {
    const prefixo = `${ano}-${pad(mes + 1)}-`;
    return this.state.datas.filter(d => d.startsWith(prefixo)).length;
  },

  // Total de dias trabalhados = dias do contador antigo + dias marcados no calendário
  getDias() { return this.state.diasAntigos + this.state.datas.length; },

  // ---------- Movimentações ----------

  adicionarTransacao(tipo, valor, desc) {
    this.state.transacoes.push({ tipo, valor, desc, data: dataHoraAgora() });
    this.salvar();
  },

  // Remove um lançamento. Se ele era o pagamento de uma parcela, essa parcela volta a ficar pendente.
  removerTransacao(index) {
    const t = this.state.transacoes[index];
    this.state.transacoes.splice(index, 1);
    if (t && t.parcelaId) {
      const p = this.state.parcelamentos.find(x => x.id === t.parcelaId);
      if (p) p.pagas = p.pagas.filter(n => n !== t.parcelaNum);
    }
    this.salvar();
  },

  getTransacoes() { return this.state.transacoes; },

  // Apaga dias, movimentações e parcelas, mas mantém a personalização (título, diária e imagens)
  zerarTudo() {
    const config = this.state.config;
    this.state = estadoPadrao();
    this.state.config = config;
    this.salvar();
  },

  // ---------- Parcelas ----------

  getParcelamentos() { return this.state.parcelamentos; },

  // Próxima parcela a pagar: o menor número ainda não pago (null se todas já foram pagas)
  proximaParcela(p) {
    let n = 1;
    while (p.pagas.includes(n)) n++;
    if (p.total !== null && n > p.total) return null;
    return n;
  },

  // Dados prontos para a tela, um item por parcelamento
  getParcelamentosInfo() {
    return this.state.parcelamentos.map(p => {
      const proxima = this.proximaParcela(p);
      const restantes = p.total === null ? null : Math.max(0, p.total - p.pagas.length);
      return {
        id: p.id,
        nome: p.nome,
        valor: p.valor,
        total: p.total,                 // null = sem limite de parcelas
        pagas: p.pagas.length,
        proxima,                        // número da próxima parcela (null = quitado)
        restantes,                      // quantas faltam (null = sem limite)
        restanteValor: restantes === null ? null : Math.round(restantes * p.valor * 100) / 100,
        quitado: proxima === null
      };
    });
  },

  // Quanto ainda falta pagar, somando só os parcelamentos que têm número de parcelas definido
  calcParcelasRestantes() {
    const soma = this.getParcelamentosInfo().reduce((s, p) => s + (p.restanteValor || 0), 0);
    return Math.round(soma * 100) / 100;
  },

  // Cadastra um parcelamento. total = número de parcelas (null = sem limite). Retorna o id ou null se inválido.
  adicionarParcelamento(nome, valor, total) {
    const p = limparParcelamento({ id: novoId(), nome, valor, total, pagas: [] });
    if (!p) return null;
    this.state.parcelamentos.push(p);
    this.salvar();
    return p.id;
  },

  // Paga a próxima parcela: cria uma saída no histórico (que desconta do saldo) e marca a parcela como paga.
  // Retorna o número da parcela paga, ou null se não existe ou já está quitado.
  pagarParcela(id) {
    const p = this.state.parcelamentos.find(x => x.id === id);
    if (!p) return null;
    const n = this.proximaParcela(p);
    if (n === null) return null;
    this.state.transacoes.push({
      tipo: 'saida',
      valor: p.valor,
      desc: `${p.nome} — parcela ${n}${p.total === null ? '' : '/' + p.total}`,
      data: dataHoraAgora(),
      parcelaId: p.id,
      parcelaNum: n
    });
    p.pagas.push(n);
    p.pagas.sort((a, b) => a - b);
    this.salvar();
    return n;
  },

  // Desfaz o pagamento mais recente de um parcelamento (o valor volta ao saldo)
  desfazerPagamento(id) {
    for (let i = this.state.transacoes.length - 1; i >= 0; i--) {
      if (this.state.transacoes[i].parcelaId === id) {
        this.removerTransacao(i);
        return true;
      }
    }
    return false;
  },

  // Exclui o parcelamento. Os pagamentos que já foram feitos continuam no histórico.
  excluirParcelamento(id) {
    this.state.parcelamentos = this.state.parcelamentos.filter(p => p.id !== id);
    this.salvar();
  },

  // ---------- Cálculos financeiros ----------

  calcSaldo() {
    let total = this.getDias() * this.getDiaria();
    this.state.transacoes.forEach(t => {
      total += t.tipo === 'entrada' ? t.valor : -t.valor;
    });
    return total;
  },

  calcEntradas() {
    let s = this.getDias() * this.getDiaria();
    this.state.transacoes.forEach(t => { if (t.tipo === 'entrada') s += t.valor; });
    return s;
  },

  calcSaidas() {
    let s = 0;
    this.state.transacoes.forEach(t => { if (t.tipo === 'saida') s += t.valor; });
    return s;
  }
};