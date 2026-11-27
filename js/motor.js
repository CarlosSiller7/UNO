// Motor: roda a partida de verdade (no modo treino ou no navegador do dono da sala).
// Recebe ações de qualquer jogador pelo id, joga pelos bots e avisa a cada mudança.
(function () {
  const { Partida, jogadaDoBot, corteValido } = window.UnoJogo;
  const ATRASO_BOT = 1500; // tempo para todo mundo ler o anúncio
  const ATRASO_PASSAR = 900;
  const CHANCE_CORTE = 0.7; // bots às vezes não percebem que podiam cortar
  const ATRASO_CORTE = [700, 1300]; // tempo de reação do bot, antes da jogada normal

  class Motor {
    constructor(jogadores, aoMudar) {
      this.eventos = [];
      this.seq = 0;
      this.jogoId = Math.random().toString(36).slice(2, 10);
      this.aoMudar = aoMudar;
      this.timer = null;
      this.timersCorte = [];
      this.parado = false;
      this.partida = new Partida(jogadores, (msg) => this.registrar(msg));
      this.registrar({ tipo: 'inicio', ator: this.partida.atual.id });
    }

    // Cada evento ganha um número em sequência; a tela mostra os que ainda não viu.
    registrar(evento) {
      this.eventos.push({ ...evento, seq: ++this.seq });
      if (this.eventos.length > 15) this.eventos.shift();
    }

    iniciar() { this.mudou(); }

    parar() {
      this.parado = true;
      clearTimeout(this.timer);
      this.timersCorte.forEach(clearTimeout);
    }

    indiceDe(id) { return this.partida.jogadores.findIndex((j) => j.id === id); }

    acao(id, a) {
      const p = this.partida;
      const j = this.indiceDe(id);
      if (this.parado || j < 0 || p.terminou || p.jogadores[j].bot) return;

      switch (a.tipo) {
        case 'jogar':
          if (!p.jogar(j, a.cartaId, a.cor)) return;
          break;
        case 'uno':
          if (!p.dizerUno(j)) return;
          break;
        case 'passar':
          if (!p.passar(j)) return;
          break;
        case 'sacar':
          if (!p.sacar(j)) return;
          break;
        case 'zero':
          if (!p.efeitoZero(j, a.opcao, this.indiceDe(a.alvo))) return;
          break;
        case 'comprar': {
          // Clicar no monte com +2/+4 acumulado é o mesmo que pegar as cartas.
          if (p.acumulado) {
            if (!p.sacar(j)) return;
            break;
          }
          if (p.vez !== j || p.jaComprou) return;
          const carta = p.comprarNaVez(j);
          if (!carta || !p.podeJogar(carta)) {
            // Carta não serve: passa a vez sozinho depois de um instante.
            setTimeout(() => {
              if (!this.parado && p.vez === j && p.jaComprou) {
                p.passar(j);
                this.mudou();
              }
            }, ATRASO_PASSAR);
          }
          break;
        }
        default:
          return;
      }
      this.mudou();
    }

    // Jogador saiu no meio da partida: um bot assume o lugar dele.
    virarBot(id) {
      const j = this.indiceDe(id);
      if (j < 0) return;
      const jog = this.partida.jogadores[j];
      if (jog.bot) return;
      jog.bot = true;
      this.registrar({ tipo: 'saiu', ator: jog.id, nome: jog.nome });
      jog.nome += ' (bot)';
      this.mudou();
    }

    mudou() {
      if (this.parado) return;
      const p = this.partida;
      this.aoMudar(this.estado());
      clearTimeout(this.timer);
      if (!p.terminou && p.atual.bot) this.timer = setTimeout(() => this.turnoBot(), ATRASO_BOT);
      this.agendarCortes();
    }

    // Bots com carta idêntica à da mesa tentam cortar a vez de quem está jogando.
    agendarCortes() {
      const p = this.partida;
      const chave = p.podeCortar && !p.terminou ? `${p.topo.id}:${p.descarte.length}` : null;
      if (chave === this.chaveCorte) return; // mesma carta na mesa: mantém os cortes já agendados
      this.chaveCorte = chave;
      this.timersCorte.forEach(clearTimeout);
      this.timersCorte = [];
      if (!chave) return;
      p.jogadores.forEach((jog, j) => {
        if (!jog.bot || !p.temCorte(j) || Math.random() > CHANCE_CORTE) return;
        const [min, max] = ATRASO_CORTE;
        this.timersCorte.push(setTimeout(() => this.corteBot(j), min + Math.random() * (max - min)));
      });
    }

    corteBot(j) {
      const p = this.partida;
      if (this.parado || p.terminou || !p.jogadores[j].bot) return;
      const carta = p.jogadores[j].mao.find((c) => corteValido(c, p, j));
      if (!carta) return; // alguém foi mais rápido
      if (p.jogadores[j].mao.length === 2 && Math.random() < 0.85) p.dizerUno(j);
      if (p.jogar(j, carta.id, null)) this.mudou();
    }

    turnoBot() {
      const p = this.partida;
      if (this.parado || p.terminou || !p.atual.bot) return;
      const j = p.vez;
      if (p.zeroPendente) {
        p.zeroDoBot();
        this.mudou();
        return;
      }
      const jogada = jogadaDoBot(p);
      if (jogada) {
        if (p.atual.mao.length === 2 && Math.random() < 0.85) p.dizerUno(j); // às vezes esquecem!
        p.jogar(j, jogada.carta.id, jogada.cor);
      } else if (p.acumulado) {
        p.sacar(j); // não tem como cobrir o +2/+4
      } else if (!p.jaComprou) {
        p.comprarNaVez(j);
      } else {
        p.passar(j);
      }
      this.mudou();
    }

    // Foto da mesa que vai para a tela (e pela rede para os outros jogadores).
    estado() {
      const p = this.partida;
      return {
        jogadores: p.jogadores.map((j) => ({ id: j.id, nome: j.nome, bot: j.bot, mao: j.mao, disseUno: j.disseUno })),
        topo: p.topo,
        corAtual: p.corAtual,
        vez: p.vez,
        direcao: p.direcao,
        jaComprou: p.jaComprou,
        cartaCompradaId: p.cartaComprada ? p.cartaComprada.id : null,
        acumulado: p.acumulado,
        podeCortar: p.podeCortar,
        zeroPendente: p.zeroPendente,
        ultimo: p.ultimo,
        vencedor: p.vencedor,
        monte: p.monte.length,
        jogoId: this.jogoId,
        eventos: this.eventos,
      };
    }
  }

  window.UnoMotor = Motor;
})();
