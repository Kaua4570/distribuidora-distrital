# Como publicar (faça nesta ordem, com a loja fechada)

Antes de tudo, guarde uma cópia do site atual.

## 1. Criar os três PINs no Firebase
1. Abra https://console.firebase.google.com e entre no projeto `cardapio-digital-cafbe`.
2. **Authentication** → **Começar** → **Método de login** → ative **E-mail/senha**.
3. Aba **Users** → **Adicionar usuário**, três vezes. A senha é o PIN, com 6 números. **Os três PINs têm de ser diferentes**, porque é o PIN que define a área:

| E-mail | Quem usa |
|---|---|
| admin@diskdourado.app | Dono |
| cozinha@diskdourado.app | Cozinha |
| entrega@diskdourado.app | Entregadores |

Não precisa que esses e-mails existam de verdade. Não use PINs como 123456.

4. Deixe **ligada** a criação de contas (Authentication → Configurações → Ações do usuário →
   "Permitir a criação (inscrição)"). É ela que deixa o administrador criar PINs pelo painel.
   Estranhos podem até criar uma conta, mas sem usuário cadastrado no painel ela não acessa nada.

Depois disso, novos PINs (entregadores, cozinha, outros administradores) são criados no próprio
painel: **Ajustes → Usuários e PINs**. Não repita PINs.

## 2. Enviar os arquivos
Envie **todos** os arquivos desta pasta para a hospedagem.

## 3. Trocar as regras do banco
**Firestore Database** → **Regras** → apague tudo, cole o conteúdo de
`firestore.rules` → **Publicar**. Só neste passo o banco fica protegido.

## 4. Testar
1. Faça um pedido com entrega pelo site.
2. Em `admin.html`, digite o PIN do administrador e aceite.
3. Em outro aparelho, abra `cozinha.html`, digite o PIN da cozinha e toque em **Pronto**.
4. Em outro aparelho, abra `entrega.html`, digite o PIN da entrega, pegue e entregue.

Se algo der "sem acesso", confira se os e-mails estão escritos exatamente como na tabela.

## Dia a dia
- Cada aparelho fica logado até tocar em **Sair**.
- Para tirar o acesso de alguém: **Ajustes → Usuários e PINs → Remover**.
- Os preços do pedido vêm do aparelho do cliente: confira o total antes de aceitar.
