// Conexão das salas online de todos os jogos, pelo Supabase Realtime (broadcast + presence).
(function () {
  const { SUPABASE_URL, SUPABASE_KEY } = window.SalasConfig;
  const EVENTOS = ['sala', 'entrar', 'recusado', 'estado', 'acao', 'encerrar'];
  const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let cliente = null;

  function obterCliente() {
    if (!cliente) {
      if (!window.supabase) throw new Error('Sem internet: não deu para carregar o servidor das salas.');
      cliente = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    }
    return cliente;
  }

  function gerarCodigo() {
    return Array.from({ length: 5 }, () => ALFABETO[Math.floor(Math.random() * ALFABETO.length)]).join('');
  }

  // ao: { mensagem(evento, payload), presenca(ids) }
  // jogo: prefixo do canal, para salas de jogos diferentes nunca se misturarem ('uno', 'adedonha'...).
  function conectar(codigo, eu, ao, jogo = 'uno') {
    const sb = obterCliente();
    const canal = sb.channel(`${jogo}-sala-${codigo}`, {
      config: { broadcast: { self: false }, presence: { key: eu.id } },
    });
    for (const ev of EVENTOS) canal.on('broadcast', { event: ev }, ({ payload }) => ao.mensagem(ev, payload));
    canal.on('presence', { event: 'sync' }, () => ao.presenca(Object.keys(canal.presenceState())));

    return new Promise((resolver, rejeitar) => {
      let pronto = false;
      const limite = setTimeout(() => {
        if (!pronto) {
          sb.removeChannel(canal);
          rejeitar(new Error('O servidor das salas não respondeu. Tente de novo.'));
        }
      }, 10000);

      canal.subscribe(async (status) => {
        if (pronto) return;
        if (status === 'SUBSCRIBED') {
          pronto = true;
          clearTimeout(limite);
          await canal.track({ nome: eu.nome });
          resolver({
            enviar: (event, payload) => canal.send({ type: 'broadcast', event, payload }),
            sair: () => {
              canal.untrack();
              sb.removeChannel(canal);
            },
          });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          pronto = true;
          clearTimeout(limite);
          sb.removeChannel(canal);
          rejeitar(new Error('Não foi possível conectar ao servidor das salas.'));
        }
      });
    });
  }

  window.Salas = { conectar, gerarCodigo };
})();
