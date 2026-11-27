// Regras do jogo e inteligência dos bots (sem nada de interface aqui).
(function () {
  const CORES = ['vermelho', 'amarelo', 'verde', 'azul'];
  const NOME_COR = { vermelho: 'Vermelho', amarelo: 'Amarelo', verde: 'Verde', azul: 'Azul' };

  const QTD_BARALHOS = 2;

  // Um baralho tem 108 cartas; o monte junta QTD_BARALHOS deles (216 cartas).
  function criarBaralho() {
    const baralho = [];
    let id = 0;
    for (let b = 0; b < QTD_BARALHOS; b++) {
      for (const cor of CORES) {
        baralho.push({ id: id++, cor, valor: '0' });
        for (let r = 0; r < 2; r++) {
          for (let n = 1; n <= 9; n++) baralho.push({ id: id++, cor, valor: String(n) });
          for (const v of ['pular', 'inverter', '+2']) baralho.push({ id: id++, cor, valor: v });
        }
      }
      for (let i = 0; i < 4; i++) {
        baralho.push({ id: id++, cor: 'coringa', valor: 'coringa' });
        baralho.push({ id: id++, cor: 'coringa', valor: '+4' });
      }
    }
    return baralho;
  }

  function embaralhar(lista) {
    for (let i = lista.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [lista[i], lista[j]] = [lista[j], lista[i]];
    }
    return lista;
  }

  const ehNumero = (c) => /^\d$/.test(c.valor);

  // Regra compartilhada entre o motor e a tela.
  // m: { topo, corAtual, acumulado, jaComprou, cartaCompradaId }
  function cartaValida(carta, m) {
    // Depois de comprar, só a carta comprada pode ser jogada.
    if (m.jaComprou && carta.id !== m.cartaCompradaId) return false;
    if (m.acumulado > 0) {
      // Há +2/+4 acumulado: só vale cobrir.
      // +2 na mesa: cobre com +2 de qualquer cor ou com +4.
      // +4 na mesa: cobre com +4, ou com +2 da cor escolhida por quem jogou o +4.
      if (carta.valor === '+4') return true;
      if (carta.valor !== '+2') return false;
      return m.topo.valor === '+2' || carta.cor === m.corAtual;
    }
    return carta.cor === 'coringa' || carta.cor === m.corAtual || carta.valor === m.topo.valor;
  }

  // Corte: com 3+ jogadores, quem tem uma carta idêntica (mesma cor e mesmo valor) à que acabou
  // de ser jogada pode jogá-la antes do jogador da vez, que perde a vez.
  // m: { jogadores, vez, vencedor, topo, podeCortar, ultimo }   j: índice de quem quer cortar
  function corteValido(carta, m, j) {
    return m.jogadores.length >= 3 && m.podeCortar && m.vencedor === null
      && j !== m.vez && j !== m.ultimo
      && carta.cor !== 'coringa' && carta.cor === m.topo.cor && carta.valor === m.topo.valor;
  }

  function descrever(carta, cor) {
    const nomeCor = NOME_COR[cor];
    switch (carta.valor) {
      case 'pular': return `Pular ${nomeCor}`;
      case 'inverter': return `Inverter ${nomeCor}`;
      case '+2': return `+2 ${nomeCor}`;
      case 'coringa': return `Coringa (cor: ${nomeCor})`;
      case '+4': return `Coringa +4 (cor: ${nomeCor})`;
      default: return `${carta.valor} ${nomeCor}`;
    }
  }

  class Partida {
    // jogadores: [{ id, nome, bot }]
    constructor(jogadores, registrar) {
      this.registrar = registrar || (() => {});
      this.jogadores = jogadores.map((j) => ({ id: j.id, nome: j.nome, bot: !!j.bot, mao: [], disseUno: false }));
      this.monte = embaralhar(criarBaralho());
      this.descarte = [];
      this.vez = 0;
      this.direcao = 1;
      this.jaComprou = false;
      this.cartaComprada = null;
      this.acumulado = 0; // cartas que o jogador da vez terá de pegar se não cobrir o +2/+4
      this.podeCortar = false; // a última carta jogada ainda pode ser cortada?
      this.ultimo = null;      // índice de quem jogou a última carta
      this.zeroPendente = false; // quem jogou um 0 ainda vai escolher ver ou trocar mãos
      this.vencedor = null;

      for (let r = 0; r < 7; r++) for (const j of this.jogadores) j.mao.push(this.monte.pop());

      // A primeira carta da mesa é sempre um número.
      const inicial = this.monte.splice(this.monte.findIndex(ehNumero), 1)[0];
      this.descarte.push(inicial);
      this.corAtual = inicial.cor;
      this.vez = Math.floor(Math.random() * this.jogadores.length);
    }

    get topo() { return this.descarte[this.descarte.length - 1]; }
    get atual() { return this.jogadores[this.vez]; }
    get terminou() { return this.vencedor !== null; }

    indice(passos = 1) {
      const n = this.jogadores.length;
      return (((this.vez + this.direcao * passos) % n) + n) % n;
    }

    podeJogar(carta) {
      return cartaValida(carta, {
        topo: this.topo,
        corAtual: this.corAtual,
        acumulado: this.acumulado,
        jaComprou: this.jaComprou,
        cartaCompradaId: this.cartaComprada ? this.cartaComprada.id : null,
      });
    }

    reabastecer() {
      if (this.descarte.length <= 1) return;
      const topo = this.descarte.pop();
      this.monte = embaralhar(this.descarte);
      this.descarte = [topo];
      this.registrar({ tipo: 'reembaralhou' });
    }

    comprar(j, qtd) {
      const compradas = [];
      for (let i = 0; i < qtd; i++) {
        if (!this.monte.length) this.reabastecer();
        if (!this.monte.length) break;
        const carta = this.monte.pop();
        this.jogadores[j].mao.push(carta);
        compradas.push(carta);
      }
      this.jogadores[j].disseUno = false;
      return compradas;
    }

    temCorte(j) {
      return this.jogadores[j].mao.some((c) => corteValido(c, this, j));
    }

    dizerUno(j) {
      const p = this.jogadores[j];
      if ((j !== this.vez && !this.temCorte(j)) || p.mao.length !== 2 || p.disseUno) return false;
      p.disseUno = true;
      this.registrar({ tipo: 'uno', ator: p.id });
      return true;
    }

    jogar(j, cartaId, corEscolhida) {
      if (this.terminou || this.zeroPendente) return false;
      const p = this.jogadores[j];
      const i = p.mao.findIndex((c) => c.id === cartaId);
      if (i < 0) return false;
      const carta = p.mao[i];
      const corte = j !== this.vez;
      if (corte) {
        if (!corteValido(carta, this, j)) return false;
        // Corte: quem estava na vez perde a vez e a partida segue a partir de quem cortou.
        this.registrar({ tipo: 'cortou', ator: p.id, alvo: this.atual.id, carta, cor: carta.cor });
        this.vez = j;
        this.jaComprou = false;
        this.cartaComprada = null;
      }
      if (!this.podeJogar(carta)) return false;
      if (carta.cor === 'coringa' && !CORES.includes(corEscolhida)) return false;

      p.mao.splice(i, 1);
      this.descarte.push(carta);
      this.corAtual = carta.cor === 'coringa' ? corEscolhida : carta.cor;
      const cor = this.corAtual;

      if (!p.mao.length) {
        this.vencedor = j;
        this.registrar({ tipo: 'jogou', ator: p.id, carta, cor });
        this.registrar({ tipo: 'venceu', ator: p.id });
        return true;
      }

      if (carta.valor === '+2' || carta.valor === '+4') this.acumulado += carta.valor === '+2' ? 2 : 4;

      // Um evento só por jogada, já dizendo o efeito (ex.: "Bia jogou +2: Léo deve pegar duas cartas").
      const alvoIdx = this.indice(1);
      const TIPO_EVENTO = { pular: 'pular', inverter: 'inverter', '+2': 'mais2', coringa: 'coringa', '+4': 'mais4' };
      // No corte com número, o anúncio do corte já diz qual carta foi jogada.
      if (!corte || TIPO_EVENTO[carta.valor]) this.registrar({
        tipo: TIPO_EVENTO[carta.valor] || 'jogou',
        ator: p.id,
        alvo: this.jogadores[alvoIdx].id,
        carta,
        cor,
        acumulado: this.acumulado,
        doisJogadores: this.jogadores.length === 2,
      });

      if (p.mao.length === 1 && !p.disseUno) {
        this.comprar(j, 2);
        this.registrar({ tipo: 'esqueceuUno', ator: p.id, qtd: 2 });
      }

      switch (carta.valor) {
        case 'pular':
          this.avancar(2);
          break;
        case 'inverter':
          if (this.jogadores.length === 2) {
            this.avancar(2); // com 2 jogadores, inverter funciona como pular
          } else {
            this.direcao *= -1;
            this.avancar(1);
          }
          break;
        case '0':
          // A vez só passa depois que o jogador escolher o efeito (ver efeitoZero).
          this.zeroPendente = true;
          this.podeCortar = false;
          this.ultimo = j;
          return true;
        // +2/+4: o próximo decide se cobre ou pega as cartas acumuladas (ver sacar).
        default:
          this.avancar(1);
      }
      this.podeCortar = true;
      this.ultimo = j;
      return true;
    }

    // Efeito do 0: opcao 'ver' (espia a mão do alvo), 'trocar' (troca de mão com o alvo) ou 'nada'.
    efeitoZero(j, opcao, alvo) {
      if (this.terminou || !this.zeroPendente || j !== this.vez) return false;
      const p = this.jogadores[j];
      if (opcao !== 'nada') {
        const a = this.jogadores[alvo];
        if (!a || alvo === j || (opcao !== 'ver' && opcao !== 'trocar')) return false;
        if (opcao === 'trocar') {
          [p.mao, a.mao] = [a.mao, p.mao];
          p.disseUno = false;
          a.disseUno = false;
        }
        this.registrar({ tipo: opcao === 'ver' ? 'espiou' : 'trocou', ator: p.id, alvo: a.id });
      }
      this.zeroPendente = false;
      this.avancar(1);
      this.podeCortar = true;
      this.ultimo = j;
      return true;
    }

    // Bot escolhe o efeito do 0: troca com quem tem menos cartas que ele, senão só espia.
    zeroDoBot() {
      const j = this.vez;
      const outros = this.jogadores.map((x, i) => i).filter((i) => i !== j);
      const menor = outros.reduce((a, b) => (this.jogadores[b].mao.length < this.jogadores[a].mao.length ? b : a));
      const opcao = this.jogadores[menor].mao.length < this.atual.mao.length ? 'trocar' : 'ver';
      return this.efeitoZero(j, opcao, menor);
    }

    // Pega as cartas acumuladas pelos +2/+4 e perde a vez.
    sacar(j) {
      if (this.terminou || j !== this.vez || !this.acumulado || this.zeroPendente) return false;
      const qtd = this.acumulado;
      this.acumulado = 0;
      this.podeCortar = false;
      const compradas = this.comprar(j, qtd);
      this.registrar({ tipo: 'sacou', ator: this.jogadores[j].id, qtd: compradas.length });
      this.avancar(1);
      return true;
    }

    comprarNaVez(j) {
      if (this.terminou || j !== this.vez || this.jaComprou || this.acumulado || this.zeroPendente) return null;
      const [carta] = this.comprar(j, 1);
      this.jaComprou = true;
      this.podeCortar = false;
      this.cartaComprada = carta || null;
      this.registrar({ tipo: 'comprou', ator: this.jogadores[j].id, qtd: carta ? 1 : 0 });
      return carta || null;
    }

    passar(j) {
      if (this.terminou || j !== this.vez || !this.jaComprou || this.zeroPendente) return false;
      this.registrar({ tipo: 'passou', ator: this.jogadores[j].id });
      this.podeCortar = false;
      this.avancar(1);
      return true;
    }

    avancar(passos) {
      this.vez = this.indice(passos);
      this.jaComprou = false;
      this.cartaComprada = null;
    }
  }

  // ---------- Bots ----------

  function corPreferida(mao, ignorar) {
    const contagem = Object.fromEntries(CORES.map((c) => [c, 0]));
    for (const c of mao) if (c !== ignorar && c.cor !== 'coringa') contagem[c.cor]++;
    const maior = Math.max(...Object.values(contagem));
    const empatadas = CORES.filter((c) => contagem[c] === maior);
    return empatadas[Math.floor(Math.random() * empatadas.length)];
  }

  // Devolve { carta, cor } ou null se não houver jogada.
  function jogadaDoBot(partida) {
    const mao = partida.atual.mao;
    const jogaveis = mao.filter((c) => partida.podeJogar(c));
    if (!jogaveis.length) return null;

    const ameaca = partida.jogadores[partida.indice(1)].mao.length <= 2;
    const pontuar = (c) => {
      let s;
      if (c.cor === 'coringa') {
        s = ameaca && c.valor === '+4' ? 50 : -20; // guarda coringas para o fim
      } else if (c.valor === 'pular' || c.valor === '+2') {
        s = ameaca ? 40 : 10;
      } else if (c.valor === 'inverter') {
        s = ameaca ? 30 : 8;
      } else {
        s = 5 + Number(c.valor) / 10; // livra-se dos números altos primeiro
      }
      if (c.cor !== 'coringa') s += mao.filter((x) => x.cor === c.cor).length;
      return s + Math.random();
    };

    jogaveis.sort((a, b) => pontuar(b) - pontuar(a));
    const carta = jogaveis[0];
    return { carta, cor: carta.cor === 'coringa' ? corPreferida(mao, carta) : null };
  }

  window.UnoJogo = { Partida, jogadaDoBot, cartaValida, corteValido, CORES, NOME_COR, descrever };
})();
