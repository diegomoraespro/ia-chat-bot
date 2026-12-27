# Assistente de IA para PDFs

Aplicação de chat em Next.js para conversar naturalmente com a IA, enviar PDFs e receber respostas fundamentadas com citações de página. Também responde a perguntas gerais sem exigir um arquivo.

## Requisitos

- Node.js 22.3 ou superior.
- Uma chave com acesso à Gemini API.

## Configuração e execução

Crie `.env.local` na raiz do projeto com **uma** destas variáveis:

```env
GEMINI_API_KEY=sua_chave_gemini
```

Ou, para compatibilidade:

```env
GOOGLE_API_KEY=sua_chave_google
```

Mantenha a chave somente no servidor; não use o prefixo `NEXT_PUBLIC_`.

Instale dependências e inicie o ambiente local:

```bash
npm ci
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000).

Para validar a versão de produção:

```bash
npm run build
npm run start
```

## PDFs e privacidade

- Envie um ou mais PDFs pelo seletor de arquivos ou arraste-os para a área de upload. O limite é 20 MB por envio.
- O PDF original não é gravado em disco, banco de dados ou armazenamento do navegador. O servidor mantém temporariamente apenas os trechos extraídos e vetores de busca em memória, isolados por sessão.
- A sessão expira após 30 minutos sem atividade. Use **Nova pesquisa** para apagar imediatamente os trechos e começar outra; recarregar a página também inicia uma sessão nova, então envie o PDF novamente.
- Reiniciar o servidor descarta todas as sessões ativas. Esse armazenamento em memória é adequado a uma única instância do app, não a múltiplos servidores sem um cache compartilhado.
- O texto do PDF é enviado à Gemini API para criar embeddings e responder às perguntas. Não coloque dados que não possam ser processados por esse serviço.
- A aplicação consulta somente PDFs enviados pelo usuário; não lê `documentos/`.
- PDFs com texto selecionável são suportados. Arquivos digitalizados apenas como imagem precisam de OCR, que não está incluído.
- Perguntas sobre documentos usam os trechos temporários da sessão e citam arquivo e página.

## Rotas

- `GET /api/documentos?sessionId=...` cria ou lista os documentos temporários da sessão.
- `DELETE /api/documentos?sessionId=...` encerra a sessão e remove seus trechos da memória.
- `POST /api/upload` recebe `sessionId` e os PDFs no campo `arquivos`.
- `POST /api/perguntar` recebe `{ "message": "...", "sessionId": "..." }` ou `{ "pergunta": "..." }` e retorna `reply`/`resposta` e citações.
- `POST /api/chat` é um alias de `/api/perguntar`.

## Testes

```bash
npm test
```

O tema claro/escuro é alternável na interface e a preferência fica salva no navegador.
