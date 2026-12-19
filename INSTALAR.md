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

## Novidades (vitrine, ofertas e cupons)

1. **Publique as regras de novo** (Firestore → Regras → colar o `firestore.rules` deste zip → Publicar). O pedido agora leva dois campos novos (`desconto` e `cupom`); sem as regras novas o Firebase recusa o pedido.
2. **Ajustes → Vitrine da loja:** foto de capa, frase, tempo de entrega, horário (abrir/fechar sozinho), entrega grátis acima de R$ X e cartão fidelidade (o cartão só aparece no Perfil do cliente se você escrever o prêmio).
3. **Ajustes → Cupons:** crie códigos (porcentagem ou reais, com pedido mínimo). O primeiro cupom ativo aparece em destaque na tela inicial.
4. **Cardápio → produto:** "Preço antigo" mostra o preço riscado e o selo de desconto; "Levando a partir de" + "Preço cada" cria o "leve mais, pague menos". Produtos assim entram na seção **Em oferta** e nos balões Ofertas e Leve mais.
5. Com a loja **fechada** (botão Loja ou horário), o cliente vê o cardápio, mas não consegue finalizar o pedido.

## Nesta versão

- **Sair** em qualquer tela da equipe leva ao `painel.html`; o administrador que abre a cozinha ou a entrega pelo painel tem o botão **← Painel**.
- Animações do pedido (recebido, preparando, pronto, saiu, entregue) e a barra **Pedido em andamento** nas telas Início e Buscar.
- **Observação por item** na sacola; aparece no WhatsApp, na cozinha, na entrega e no painel.
- Se o site parecer o antigo depois de enviar os arquivos, feche e abra o navegador (os endereços dos scripts mudaram para `?v=3` para forçar a atualização).
