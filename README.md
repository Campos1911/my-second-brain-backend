# My Second Brain — Backend

API backend do **My Second Brain**, um projeto pessoal para organização financeira.

Este repositório contém **apenas o backend** (API REST). O frontend é um projeto separado (Next.js) que consome esta API.

## Funcionalidades implementadas (produto suportado)

Os módulos **suportados e prontos para uso** nesta versão são de **finanças + autenticação**:

- **Autenticação**: registro de usuário (`POST /users`) e login com JWT (`POST /auth/login`).
- **Categorias**: CRUD de categorias (receita/despesa), com categorias do usuário e suporte a soft delete.
- **Transações**: CRUD de transações financeiras manuais, com filtros (mês/ano, categorias, método de pagamento, busca textual), paginação, resumo (`/transactions/summary`) e breakdown por categoria (`/transactions/category-breakdown`).
- **Gastos padrões (recorrentes)**: CRUD de gastos padrões do mês e lançamento/re-lançamento mensal (`POST /recurring-transactions/launch`).

> Escopo atual do produto: **finanças + autenticação**. O repositório pode conter outros módulos/endpoints em estágio inicial/experimental (ex.: tarefas, fitness, nutrição), mas eles **não fazem parte do produto suportado** nesta versão e não devem ser considerados prontos para uso.

## Stack

**Backend (este repositório)**
- [NestJS](https://nestjs.com/) 11 (TypeScript)
- [Prisma](https://www.prisma.io/) 7 + PostgreSQL
- Autenticação com Passport JWT (`bcrypt` para hash de senha)
- Validação com `class-validator` / `class-transformer`
- Rate limiting com `@nestjs/throttler`
- Documentação OpenAPI/Swagger em `/docs`

**Frontend (repositório separado)**
- Next.js 15 / React 19
- Comunicação com a API via fetch wrapper em `lib/api.ts` (sem TanStack Query, Zustand, React Hook Form, Zod ou Axios)

## Estrutura do repositório

```text
.
├── prisma/                 # Schema, migrações e seed do banco (Prisma)
├── src/
│   ├── common/             # Config, decorators, filtros e utilitários
│   ├── modules/            # Módulos NestJS (auth, users, categories, finance, recurring-transactions, ...)
│   ├── prisma/             # Módulo/serviço Prisma
│   ├── app.module.ts
│   └── main.ts
├── package.json
└── tsconfig.json
```

## Como executar localmente

### Pré-requisitos

- [Node.js](https://nodejs.org/) 18+ (recomendado 20+)
- PostgreSQL em execução (local ou Docker)

### 1) Backend (este repositório)

1. Instale as dependências:

   ```bash
   npm install
   ```

2. Crie um arquivo `.env` na raiz do repositório:

   ```env
   DATABASE_URL="postgresql://usuario:senha@localhost:5432/secondbrain?schema=public"
   JWT_SECRET="uma_chave_secreta_segura"
   PORT=3333
   ```

   - `DATABASE_URL` (obrigatória): conexão PostgreSQL.
   - `JWT_SECRET` (obrigatória): segredo para assinar os tokens JWT.
   - `PORT` (opcional): porta da API (padrão `8080` se omitida; use `3333` para alinhar com o frontend).

3. Aplique as migrações do banco (também gera o Prisma Client):

   ```bash
   npx prisma migrate dev
   ```

4. (Opcional) Popule o banco com dados de demonstração:

   ```bash
   npx prisma db seed
   ```

   O seed cria um usuário de demonstração: `demo@secondbrain.com` / `senhaSegura123`. Ele também popula dados de exemplo de finanças e, atualmente, dados de outros domínios em estágio experimental (tarefas/fitness/nutrição) presentes no código — esses domínios não são produto suportado nesta versão.

5. Inicie a API em modo desenvolvimento:

   ```bash
   npm run start:dev
   ```

   API disponível em `http://localhost:3333` (ou na porta configurada). Documentação Swagger em `http://localhost:3333/docs`.

### 2) Frontend (repositório separado)

> O frontend não faz parte deste repositório. Os passos abaixo assumem que você clonou o repositório do frontend (`my-second-brain-frontend`).

1. No repositório do frontend, instale as dependências:

   ```bash
   npm install
   ```

2. Crie um arquivo `.env.local` no frontend:

   ```env
   NEXT_PUBLIC_API_URL="http://localhost:3333"
   ```

   (`NEXT_PUBLIC_API_URL` aponta para a URL da API; fallback padrão: `http://localhost:3333`.)

3. Inicie o frontend:

   ```bash
   npm run dev
   ```

   Acesse `http://localhost:3000`.

### Verificação manual (fluxo de login)

Com backend e frontend rodando e o banco migrado:

1. Abra `http://localhost:3000`.
2. Crie uma conta (registro) ou use o usuário de seed (`demo@secondbrain.com` / `senhaSegura123`, se você executou o seed).
3. Faça login — você deve ser autenticado e redirecionado para a área logada, confirmando que o frontend está se comunicando com a API (`NEXT_PUBLIC_API_URL`).

Alternativa só com a API (Swagger): abra `http://localhost:3333/docs`, crie um usuário em `POST /users` e faça login em `POST /auth/login` para obter o token JWT.

## Scripts úteis (backend)

```bash
npm run start:dev    # desenvolvimento (watch)
npm run build        # gera Prisma Client + build Nest
npm run start:prod   # executa build de produção (dist/main)
npm run test         # testes unitários
npm run test:e2e     # testes e2e
npm run lint         # eslint
```

## Roadmap / não suportado nesta versão

Os domínios abaixo **não fazem parte do produto suportado** nesta versão. Existem módulos/endpoints e modelos no código em estágio inicial/experimental (scaffolding), mas **não devem ser considerados prontos para uso**: não há garantia de completude, não há fluxos de frontend suportados para eles e podem mudar sem compatibilidade.

- **Tarefas** — planejamento/gestão de tarefas (não implementado como produto suportado / roadmap).
- **Fitness** — treinos, exercícios e acompanhamento fitness (não implementado como produto suportado / roadmap).
- **Nutrição** — registro alimentar/metas nutricionais (não implementado como produto suportado / roadmap).

Para esta versão, considere como produto apenas **autenticação + finanças** (categorias, transações, resumo/breakdown, gastos padrões/lançamento). Qualquer evolução nesses domínios será tratada em issues/specs futuras antes de ser considerada parte do produto suportado.

## Licença

Distribuído sob a licença [MIT](LICENSE).
