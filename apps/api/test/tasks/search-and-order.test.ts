import { beforeEach, describe, expect, it } from 'vitest';
import { freshApi, type Send } from '../support/requests';

type Titled = { id: string; title: string };

describe('busca por título e ordenação de metas', () => {
  let send: Send;

  beforeEach(async () => {
    ({ send } = await freshApi());
  });

  const titles = async (path: string, term: string) => {
    const result = await send<Titled[]>('GET', `${path}${encodeURIComponent(term)}`);
    expect(result.status).toBe(200);
    return result.data.map((item) => item.title);
  };

  it('ignora acentos e maiúsculas em tarefas, projetos e metas', async () => {
    const title = 'Época de AÇÃO';
    expect((await send('POST', '/tasks', { json: { title } })).status).toBe(201);
    expect((await send('POST', '/projects', { json: { title } })).status).toBe(201);
    expect((await send('POST', '/goals', { json: { title, areaKey: 'studies' } })).status).toBe(
      201,
    );
    for (const path of ['/tasks?search=', '/projects?search=', '/goals?q=']) {
      for (const term of ['Época', 'época', 'EPOCA', 'ação', 'acao']) {
        expect(await titles(path, term), `${path}${term}`).toEqual([title]);
      }
      expect(await titles(path, 'épico')).toEqual([]);
    }
  });

  it('aceita busca longa e trata %, _ e \\ como texto', async () => {
    const long = 'Revisão completa do planejamento anual com todas as áreas da vida incluídas';
    await send('POST', '/tasks', { json: { title: long } });
    await send('POST', '/tasks', { json: { title: 'Ler 50% do livro_a\\b' } });
    expect(await titles('/tasks?search=', long)).toEqual([long]);
    for (const term of ['50%', '_a', 'a\\b']) {
      expect(await titles('/tasks?search=', term)).toEqual(['Ler 50% do livro_a\\b']);
    }
    expect(await titles('/tasks?search=', '%x')).toEqual([]);
  });

  it('ordena metas pelo progresso como número, com paginação', async () => {
    for (const progress of [5, 100, 60, 0, 95]) {
      const goal = await send('POST', '/goals', {
        json: { title: `Meta ${progress}`, areaKey: 'studies', manualProgress: progress },
      });
      expect(goal.status).toBe(201);
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await send<Titled[]>(
        'GET',
        `/goals?sort=progress&limit=2${cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`}`,
      );
      expect(page.status).toBe(200);
      seen.push(...page.data.map((goal) => goal.title));
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    expect(seen).toEqual(['Meta 100', 'Meta 95', 'Meta 60', 'Meta 5', 'Meta 0']);
  });
});
