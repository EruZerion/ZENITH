"""Formatting utilities for WhatsApp-Discord bridge."""

import re
import discord


def convert_embed_to_wa_text(embed: discord.Embed) -> str:
    """Convert a Discord embed to WhatsApp-compatible text."""
    lines = []

    if embed.title:
        lines.append(f"*{embed.title}*")

    if embed.description:
        lines.append(embed.description)

    for field in embed.fields:
        name = field.name.replace("**", "*").replace("__", "_")
        value = field.value.replace("**", "*").replace("__", "_")
        lines.append(f"\n*{name}*")
        lines.append(value)

    if embed.footer and embed.footer.text:
        lines.append(f"\n_{embed.footer.text}_")

    return "\n".join(lines).strip()


def chunk_text(text: str, max_length: int = 4000) -> list[str]:
    """Split text into chunks for WhatsApp message limits."""
    if len(text) <= max_length:
        return [text]

    chunks = []
    current_chunk = ""

    for line in text.split("\n"):
        if len(current_chunk) + len(line) + 1 > max_length:
            if current_chunk:
                chunks.append(current_chunk.strip())
            current_chunk = line + "\n"
        else:
            current_chunk += line + "\n"

    if current_chunk:
        chunks.append(current_chunk.strip())

    return chunks


def clean_markdown_for_wa(text: str) -> str:
    """Clean Discord markdown for WhatsApp."""
    text = re.sub(r"\*\*(.+?)\*\*", r"*\1*", text)
    text = re.sub(r"__(.+?)__", r"_\1_", text)
    text = re.sub(r"`(.+?)`", r"\1", text)
    text = re.sub(r"```.+?```", "", text, flags=re.DOTALL)
    text = re.sub(r"<@!?(\d+)>", r"@user", text)
    text = re.sub(r"<#(\d+)>", r"#channel", text)
    text = re.sub(r"<:(\w+):\d+>", r":\1:", text)
    return text