# Como publicar (faça nesta ordem, com a loja fechada)

Antes de tudo, guarde uma cópia do site atual.

## Endereço único da equipe
Todos entram por **painel.html** (ex.: seusite.github.io/Card-pio/painel.html). Digitou o PIN, o site abre a área certa: administrador, cozinha ou entrega.

## 1. Criar o PIN do administrador no Firebase
1. Abra https://console.firebase.google.com e entre no projeto `cardapio-digital-cafbe`.
2. **Authentication** → **Método de login** → **E-mail/senha** ligado, e deixe **ligada** a opção
   "Permitir a criação (inscrição)" em Configurações → Ações do usuário.
3. **Authentication** → **Usuários**: apague os usuários `cozinha@diskdourado.app` e
   `entrega@diskdourado.app` (não são mais usados).
4. Apague `admin@diskdourado.app` e toque em **Adicionar usuário** de novo:
   e-mail `admin@diskdourado.app`, senha = o PIN do administrador (6 números).

Os PINs da cozinha (até 2) e da entrega (até 2) são criados no painel:
**Ajustes → Usuários e PINs**. Não repita PINs.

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
