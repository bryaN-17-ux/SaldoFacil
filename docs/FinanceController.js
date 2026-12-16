// ============================================================
// CONTROLLER — conecta Model e View, responde aos eventos
// ============================================================

const FinanceController = {

  // Mês exibido no calendário (mes de 0 a 11)
  mes: new Date().getMonth(),
  ano: new Date().getFullYear(),

  init() {
    // Vincula os botões principais
    document.getElementById('cal-prev').addEventListener('click', () => this.mudarMes(-1));
    document.getElementById('cal-next').addEventListener('click', () => this.mudarMes(1));
    document.getElementById('btn-entrada').addEventListener('click', () => this.registrar('entrada'));
    document.getElementById('btn-saida').addEventListener('click', () => this.registrar('saida'));
    document.getElementById('btn-zerar').addEventListener('click', () => this.zerarTudo());

    // Parcelas: botão "Adicionar" e tecla Enter nos três campos
    document.getElementById('btn-add-parcela').addEventListener('click', () => this.adicionarParcela());
    ['parcela-nome', 'parcela-valor', 'parcela-total'].forEach(id => {
      document.getElementById(id).addEventListener('keydown', (e) => {
        if (e.key === 'Enter') this.adicionarParcela();
      });
    });

    // Painel "Personalizar"
    document.getElementById('cfg-titulo').addEventListener('input', (e) => this.salvarConfig({ titulo: e.target.value }));
    document.getElementById('cfg-subtitulo').addEventListener('input', (e) => this.salvarConfig({ subtitulo: e.target.value }));
    document.getElementById('cfg-diaria').addEventListener('change', (e) => this.salvarDiaria(e.target));
    document.getElementById('cfg-imagem').addEventListener('change', (e) => this.adicionarImagens(e.target));

    // Renderiza o estado inicial (dados do localStorage já carregados no Model)
    FinanceView.preencherConfig(FinanceModel.getConfig());
    FinanceView.renderCabecalho(FinanceModel.getConfig());
    this.renderImagens();
    this.render();
  },

  // Redesenha a tela inteira a partir do estado atual do Model
  render() {
    FinanceView.renderSaldo(FinanceModel.calcSaldo());
    FinanceView.renderDiasInfo(FinanceModel.getDias(), FinanceModel.getDiaria());
    FinanceView.renderTotais(FinanceModel.calcEntradas(), FinanceModel.calcSaidas());
    FinanceView.renderCalendario(
      this.ano, this.mes,
      FinanceModel.getDatas(), FinanceModel.hojeISO(),
      FinanceModel.diasNoMes(this.ano, this.mes),
      (iso) => this.alternarDia(iso)
    );
    FinanceView.renderParcelas(
      FinanceModel.getParcelamentosInfo(),
      FinanceModel.calcParcelasRestantes(),
      {
        pagar: (id) => this.pagarParcela(id),
        desfazer: (id) => this.desfazerPagamento(id),
        excluir: (id) => this.excluirParcelamento(id)
      }
    );
    FinanceView.renderHistorico(FinanceModel.getTransacoes(), (i) => this.remover(i));
  },

  // ---------- Parcelas ----------

  // Lê o formulário, confere os dados e cadastra o parcelamento
  adicionarParcela() {
    const { nome, valor, totalTexto } = FinanceView.getNovaParcela();

    if (!Number.isFinite(valor) || valor <= 0) {
      FinanceView.mostrarMensagemParcela('Informe o valor da parcela.', true);
      FinanceView.focar('parcela-valor');
      return;
    }

    // Número de parcelas é opcional: em branco = sem limite
    let total = null;
    if (totalTexto !== '') {
      total = Number(totalTexto);
      if (!Number.isInteger(total) || total < 1 || total > MAX_PARCELAS) {
        FinanceView.mostrarMensagemParcela(`O número de parcelas deve ser um inteiro de 1 a ${MAX_PARCELAS} (ou deixe em branco).`, true);
        FinanceView.focar('parcela-total');
        return;
      }
    }

    const id = FinanceModel.adicionarParcelamento(nome, Math.round(valor * 100) / 100, total);
    if (!id) {
      FinanceView.mostrarMensagemParcela('Não foi possível cadastrar essa parcela.', true);
      return;
    }
    FinanceView.limparNovaParcela();
    FinanceView.mostrarMensagemParcela('');
    this.render();
  },

  // Pagar a próxima parcela: vira uma saída no histórico e desconta do saldo
  pagarParcela(id) {
    FinanceModel.pagarParcela(id);
    this.render();
  },

  desfazerPagamento(id) {
    if (!confirm('Desfazer o último pagamento desta parcela? O valor volta ao saldo.')) return;
    FinanceModel.desfazerPagamento(id);
    this.render();
  },

  excluirParcelamento(id) {
    if (!confirm('Excluir esta parcela da lista? Os pagamentos já feitos continuam no histórico.')) return;
    FinanceModel.excluirParcelamento(id);
    this.render();
  },

  // ---------- Personalização ----------

  // Título, subtítulo ou diária: salva e atualiza a tela
  salvarConfig(parcial) {
    const salvou = FinanceModel.atualizarConfig(parcial);
    FinanceView.renderCabecalho(FinanceModel.getConfig());
    if ('diaria' in parcial) this.render();   // a diária muda o saldo e os totais
    FinanceView.mostrarMensagemConfig(
      salvou ? '' : 'Não foi possível salvar: o armazenamento do navegador está cheio ou bloqueado.',
      !salvou
    );
  },

  salvarDiaria(input) {
    const valor = parseFloat(input.value);
    if (Number.isFinite(valor) && valor >= 0) this.salvarConfig({ diaria: valor });
    input.value = FinanceModel.getDiaria();   // mostra o valor que ficou valendo (ou volta ao anterior se era inválido)
  },

  renderImagens() {
    FinanceView.renderImagens(FinanceModel.getImagens(), MAX_IMAGENS, (i) => this.removerImagem(i));
  },

  // Escolheu uma ou mais imagens: reduz cada uma e guarda no navegador
  async adicionarImagens(input) {
    const arquivos = Array.from(input.files || []);
    input.value = '';   // permite escolher o mesmo arquivo de novo depois

    let adicionadas = 0;
    let erro = '';
    for (const arquivo of arquivos) {
      if (FinanceModel.getImagens().length >= MAX_IMAGENS) {
        erro = `Limite de ${MAX_IMAGENS} imagens atingido. Remova uma para adicionar outra.`;
        break;
      }
      try {
        const dataUrl = await FinanceView.lerImagem(arquivo);
        const resultado = FinanceModel.adicionarImagem(dataUrl);
        if (resultado === 'ok') {
          adicionadas++;
        } else if (resultado === 'cheio') {
          erro = 'Não foi possível guardar a imagem: o armazenamento do navegador está cheio.';
          break;
        } else if (resultado === 'limite') {
          erro = `Limite de ${MAX_IMAGENS} imagens atingido. Remova uma para adicionar outra.`;
          break;
        } else {
          erro = `A imagem "${arquivo.name}" não pôde ser usada.`;
        }
      } catch (e) {
        erro = `Não foi possível abrir "${arquivo.name}". Use uma imagem JPG, PNG ou WebP.`;
      }
    }

    this.renderImagens();
    FinanceView.mostrarMensagemConfig(
      erro || (adicionadas > 0 ? FinanceView.plural(adicionadas, 'imagem adicionada', 'imagens adicionadas') + '.' : ''),
      !!erro
    );
  },

  removerImagem(i) {
    FinanceModel.removerImagem(i);
    this.renderImagens();
    FinanceView.mostrarMensagemConfig('Imagem removida.');
  },

  // ---------- Calendário ----------

  // Clique num dia do calendário: marca ou desmarca o dia trabalhado
  alternarDia(iso) {
    FinanceModel.alternarDia(iso);
    this.render();
  },

  // Setas do calendário: -1 = mês anterior, +1 = próximo mês
  mudarMes(delta) {
    this.mes += delta;
    if (this.mes < 0)  { this.mes = 11; this.ano--; }
    if (this.mes > 11) { this.mes = 0;  this.ano++; }
    this.render();
  },

  // ---------- Movimentações ----------

  registrar(tipo) {
    const desc = FinanceView.getDescricao();
    const raw = FinanceView.getValor();

    if (!Number.isFinite(raw) || raw <= 0) {
      FinanceView.focarInputValor();
      return;
    }

    const valor = Math.round(raw * 100) / 100;
    FinanceModel.adicionarTransacao(tipo, valor, desc);
    FinanceView.limparInputs();
    this.render();
  },

  remover(i) {
    if (!confirm('Remover este lançamento?')) return;
    FinanceModel.removerTransacao(i);
    this.render();
  },

  zerarTudo() {
    if (!confirm('Tem certeza que quer zerar tudo? Isso apaga todos os dias trabalhados (incluindo os marcados no calendário), todo o histórico e as parcelas cadastradas. Sua personalização (título, diária e imagens) é mantida.')) return;
    FinanceModel.zerarTudo();
    this.render();
  }
};

// Inicia a aplicação quando o DOM estiver pronto
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => FinanceController.init());
} else {
  FinanceController.init();
}