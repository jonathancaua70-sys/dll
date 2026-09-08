/**
 * Discord bot — qualquer pessoa pode gerar keys (sem owner)
 *
 * Env:
 *   DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_GUILD_ID
 *   PRODUCT_NAME
 */

const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  REST,
  Routes,
  MessageFlags
} = require("discord.js");

const store = require("./store");

const TOKEN = process.env.DISCORD_TOKEN || "";
const CLIENT_ID = process.env.DISCORD_CLIENT_ID || "";
const GUILD_ID = process.env.DISCORD_GUILD_ID || "";
const PRODUCT_NAME = process.env.PRODUCT_NAME || "7 Alem External";

const ACCENT = 0xe11d2e;

function durationLabel(days) {
  if (!days || days <= 0) return "Lifetime";
  if (days === 1) return "1 dia";
  if (days === 7) return "7 dias";
  if (days === 30) return "30 dias";
  return `${days} dias`;
}

function buildPanelEmbed() {
  return new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle("7 Alem — Gerador de Keys")
    .setDescription(
      [
        `Produto: **${PRODUCT_NAME}**`,
        "",
        "Clique em um botão abaixo para gerar uma key.",
        "A key aparece **só pra você**.",
        "",
        "Comandos: `/genkey` · `/resethwid` · `/delkey` · `/painel`"
      ].join("\n")
    )
    .setFooter({ text: "7 Alem Auth" })
    .setTimestamp();
}

function buildPanelRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("genkey:1").setLabel("1 Dia").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("genkey:7").setLabel("7 Dias").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("genkey:30").setLabel("30 Dias").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("genkey:0").setLabel("Lifetime").setStyle(ButtonStyle.Danger)
  );
}

function buildKeyEmbed(result, generatedByTag) {
  const exp =
    result.lifetime || !result.expiresAt
      ? "Nunca (Lifetime)"
      : `<t:${Math.floor(new Date(result.expiresAt).getTime() / 1000)}:F>`;

  return new EmbedBuilder()
    .setColor(ACCENT)
    .setTitle("Key gerada")
    .setDescription("Copie a key abaixo.")
    .addFields(
      { name: "Key", value: `\`${result.key}\``, inline: false },
      { name: "Duração", value: durationLabel(result.days), inline: true },
      { name: "Dispositivos", value: String(result.maxDevices), inline: true },
      { name: "Expira em", value: exp, inline: false },
      { name: "Gerada por", value: generatedByTag, inline: true }
    )
    .setFooter({ text: PRODUCT_NAME })
    .setTimestamp();
}

async function registerCommands() {
  if (!TOKEN || !CLIENT_ID) {
    console.warn("[Discord] DISCORD_TOKEN / DISCORD_CLIENT_ID ausentes — bot desativado.");
    return false;
  }

  // Sem default member permissions = qualquer pessoa no servidor pode usar
  const commands = [
    new SlashCommandBuilder()
      .setName("painel")
      .setDescription("Envia o painel (embed + botões) para gerar keys"),
    new SlashCommandBuilder()
      .setName("genkey")
      .setDescription("Gera uma key do 7 Alem")
      .addIntegerOption((o) =>
        o
          .setName("dias")
          .setDescription("Dias de validade (0 = lifetime)")
          .setRequired(true)
          .setMinValue(0)
          .setMaxValue(3650)
      )
      .addIntegerOption((o) =>
        o
          .setName("dispositivos")
          .setDescription("Máximo de HWIDs (padrão 1)")
          .setRequired(false)
          .setMinValue(1)
          .setMaxValue(10)
      )
      .addUserOption((o) =>
        o.setName("cliente").setDescription("Opcional: enviar a key na DM deste usuário").setRequired(false)
      )
      .addStringOption((o) =>
        o.setName("nota").setDescription("Nota interna").setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName("resethwid")
      .setDescription("Reseta os HWIDs de uma key")
      .addStringOption((o) => o.setName("key").setDescription("A key").setRequired(true)),
    new SlashCommandBuilder()
      .setName("delkey")
      .setDescription("Apaga uma key")
      .addStringOption((o) => o.setName("key").setDescription("A key").setRequired(true))
  ].map((c) => c.toJSON());

  const rest = new REST({ version: "10" }).setToken(TOKEN);
  if (GUILD_ID) {
    await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
    console.log(`[Discord] Slash commands registrados no guild ${GUILD_ID}`);
  } else {
    await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
    console.log("[Discord] Slash commands registrados globalmente");
  }
  return true;
}

async function startDiscordBot() {
  const ok = await registerCommands();
  if (!ok) return null;

  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
    partials: [Partials.Channel]
  });

  client.once("ready", () => {
    console.log(`[Discord] Logado como ${client.user.tag}`);
    client.user.setActivity("7 Alem Keys", { type: 3 });
  });

  client.on("interactionCreate", async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) {
        if (interaction.commandName === "painel") {
          await interaction.reply({
            embeds: [buildPanelEmbed()],
            components: [buildPanelRow()]
          });
          return;
        }

        if (interaction.commandName === "genkey") {
          const days = interaction.options.getInteger("dias", true);
          const maxDevices = interaction.options.getInteger("dispositivos") || 1;
          const cliente = interaction.options.getUser("cliente");
          const nota = interaction.options.getString("nota") || `discord:${interaction.user.id}`;

          const result = await store.createKey({
            days,
            maxDevices,
            note: nota,
            username: cliente ? cliente.username : interaction.user.username,
            createdBy: interaction.user.id
          });

          if (!result.success) {
            return interaction.reply({ content: result.message, flags: MessageFlags.Ephemeral });
          }

          const embed = buildKeyEmbed(result, `<@${interaction.user.id}>`);
          await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });

          if (cliente) {
            try {
              await cliente.send({
                embeds: [
                  new EmbedBuilder()
                    .setColor(ACCENT)
                    .setTitle("Sua key — 7 Alem")
                    .setDescription(`Olá! Aqui está sua key de acesso ao **${PRODUCT_NAME}**.`)
                    .addFields(
                      { name: "Key", value: `\`${result.key}\`` },
                      { name: "Duração", value: durationLabel(result.days) }
                    )
                    .setTimestamp()
                ]
              });
              await interaction.followUp({
                content: `Key enviada na DM de ${cliente}.`,
                flags: MessageFlags.Ephemeral
              });
            } catch {
              await interaction.followUp({
                content: `Não consegui enviar DM para ${cliente} (DM fechada).`,
                flags: MessageFlags.Ephemeral
              });
            }
          }
          return;
        }

        if (interaction.commandName === "resethwid") {
          const key = interaction.options.getString("key", true);
          const result = await store.resetHwid(key);
          return interaction.reply({
            content: result.success ? `HWIDs resetados: \`${result.key}\`` : result.message,
            flags: MessageFlags.Ephemeral
          });
        }

        if (interaction.commandName === "delkey") {
          const key = interaction.options.getString("key", true);
          const result = await store.deleteKey(key);
          return interaction.reply({
            content: result.success ? `Key apagada: \`${result.key}\`` : result.message,
            flags: MessageFlags.Ephemeral
          });
        }
      }

      if (interaction.isButton()) {
        if (!interaction.customId.startsWith("genkey:")) return;

        const days = Number(interaction.customId.split(":")[1] || "30");
        const result = await store.createKey({
          days,
          maxDevices: 1,
          note: `panel:${interaction.user.id}`,
          username: interaction.user.username,
          createdBy: interaction.user.id
        });

        if (!result.success) {
          return interaction.reply({ content: result.message, flags: MessageFlags.Ephemeral });
        }

        const embed = buildKeyEmbed(result, `<@${interaction.user.id}>`);
        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      }
    } catch (err) {
      console.error("[Discord] interaction error:", err);
      const payload = { content: "Erro ao processar. Tente de novo.", flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(payload).catch(() => {});
      } else {
        await interaction.reply(payload).catch(() => {});
      }
    }
  });

  await client.login(TOKEN);
  return client;
}

module.exports = { startDiscordBot };
