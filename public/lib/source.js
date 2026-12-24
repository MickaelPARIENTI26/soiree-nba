// D'où viennent les données : du serveur local, ou des fichiers publiés avec le site hébergé.

export function createSource({ hosted, fetch = globalThis.fetch.bind(globalThis) }) {
  async function getJson(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) throw new Error(`Réponse ${response.status}`);
    return response.json();
  }

  if (hosted) {
    const status = () => getJson('data/status.json', { cache: 'no-store' });
    return {
      status,
      sync: status, // la mise à jour est faite par l'hébergeur : la page ne fait que relire
      dataset: (version) => getJson(`data/dataset.json?v=${encodeURIComponent(version)}`),
      unreachable: 'Le site ne répond pas. Vérifie ta connexion, puis recharge cette page.',
    };
  }
  return {
    status: () => getJson('api/status'),
    sync: ({ auto = false } = {}) => getJson(auto ? 'api/sync?auto=1' : 'api/sync', { method: 'POST' }),
    dataset: () => getJson('api/dataset'),
    unreachable: 'L’application locale ne répond plus. Relance-la, puis recharge cette page.',
  };
}
