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
      // Depois de comprar, só a carta comprada pode ser jogada.
      if (this.jaComprou && (!this.cartaComprada || carta.id !== this.cartaComprada.id)) return false;
      return carta.cor === 'coringa' || carta.cor === this.corAtual || carta.valor === this.topo.valor;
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

    dizerUno(j) {
      const p = this.jogadores[j];
      if (j !== this.vez || p.mao.length !== 2 || p.disseUno) return false;
      p.disseUno = true;
      this.registrar({ tipo: 'uno', ator: p.id });
      return true;
    }

    jogar(j, cartaId, corEscolhida) {
      if (this.terminou || j !== this.vez) return false;
      const p = this.jogadores[j];
      const i = p.mao.findIndex((c) => c.id === cartaId);
      if (i < 0) return false;
      const carta = p.mao[i];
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

      // Um evento só por jogada, já dizendo o efeito (ex.: "Bia jogou +2: Léo pegou duas cartas").
      const alvoIdx = this.indice(1);
      const TIPO_EVENTO = { pular: 'pular', inverter: 'inverter', '+2': 'mais2', coringa: 'coringa', '+4': 'mais4' };
      this.registrar({
        tipo: TIPO_EVENTO[carta.valor] || 'jogou',
        ator: p.id,
        alvo: this.jogadores[alvoIdx].id,
        carta,
        cor,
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
        case '+2':
        case '+4': {
          this.comprar(alvoIdx, carta.valor === '+2' ? 2 : 4);
          this.avancar(2);
          break;
        }
        default:
          this.avancar(1);
      }
      return true;
    }

    comprarNaVez(j) {
      if (this.terminou || j !== this.vez || this.jaComprou) return null;
      const [carta] = this.comprar(j, 1);
      this.jaComprou = true;
      this.cartaComprada = carta || null;
      this.registrar({ tipo: 'comprou', ator: this.jogadores[j].id, qtd: carta ? 1 : 0 });
      return carta || null;
    }

    passar(j) {
      if (this.terminou || j !== this.vez || !this.jaComprou) return false;
      this.registrar({ tipo: 'passou', ator: this.jogadores[j].id });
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

  window.UnoJogo = { Partida, jogadaDoBot, CORES, NOME_COR, descrever };
})();
