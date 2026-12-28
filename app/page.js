"use client";

import { useEffect, useRef, useState } from "react";
import { readJsonResponse } from "../lib/http-response.mjs";
import { createSerialQueue } from "../lib/serial-queue.mjs";

const ragSuggestions = [
  ["✦", "Resumir o PDF", "Resuma os principais pontos do PDF que enviei."],
  ["↗", "Pontos importantes", "Quais são os pontos mais importantes deste documento?"],
  ["⌕", "Encontrar um assunto", "O que este documento diz sobre prazos?"]
];
const freeSuggestions = [
  ["✦", "Como fazer pipoca?", "Como faço pipoca?"],
  ["↗", "Explique um assunto", "Explique de forma simples como funciona a inteligência artificial."],
  ["⌕", "Me dê uma ideia", "Sugira uma atividade simples para fazer hoje."]
];
const maxUploadBytes = 20 * 1024 * 1024;

function CitationList({ citations }) {
  if (!citations?.length) return null;
  return (
    <div className="citation-list">
      {citations.map((citation, index) => (
        <div className="citation" key={`${citation.documento}-${citation.pagina}-${index}`}>
          <div className="citation-title">
            {citation.documento}<span>· pág. {citation.pagina}</span>
          </div>
          <p>{citation.trecho}</p>
        </div>
      ))}
    </div>
  );
}

function insertReplyAfterQuestion(messages, questionId, reply) {
  const questionIndex = messages.findIndex((message) => message.id === questionId);
  if (questionIndex === -1) return [...messages, reply];
  return [
    ...messages.slice(0, questionIndex + 1),
    reply,
    ...messages.slice(questionIndex + 1)
  ];
}

export default function Home() {
  const [documents, setDocuments] = useState(null);
  const [sessionId, setSessionId] = useState("");
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [uploadStatus, setUploadStatus] = useState("");
  const [uploadError, setUploadError] = useState(false);
  const [theme, setTheme] = useState("light");
  const [pendingQuestions, setPendingQuestions] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [isAttachmentMenuOpen, setIsAttachmentMenuOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const historyRef = useRef([]);
  const pendingQuestionsRef = useRef(0);
  const questionQueueRef = useRef(null);
  if (!questionQueueRef.current) questionQueueRef.current = createSerialQueue();
  const fileInputRef = useRef(null);
  const questionInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const suggestions = documents?.length ? ragSuggestions : freeSuggestions;

  useEffect(() => {
    let savedTheme;
    try {
      savedTheme = window.localStorage.getItem("carraro-theme");
    } catch {
      savedTheme = null;
    }
    const initialTheme = savedTheme || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    setTheme(initialTheme);
    document.documentElement.dataset.theme = initialTheme;
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === "dark" ? "#111a16" : "#f7f9f8";
  }, [theme]);

  useEffect(() => {
    const newSessionId = window.crypto.randomUUID();
    setSessionId(newSessionId);
    fetch(`/api/documentos?sessionId=${encodeURIComponent(newSessionId)}`)
      .then(async (response) => {
        const result = await readJsonResponse(response);
        if (!response.ok) throw new Error(result.erro || "Não foi possível carregar os documentos.");
        setDocuments(result.documentos);
      })
      .catch((error) => {
        setUploadStatus(error.message || "Não foi possível iniciar a conversa.");
        setUploadError(true);
      });
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, pendingQuestions]);

  useEffect(() => {
    if (!isSidebarOpen) return undefined;
    function closeOnEscape(event) {
      if (event.key === "Escape") setIsSidebarOpen(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isSidebarOpen]);

  function toggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    try {
      window.localStorage.setItem("carraro-theme", nextTheme);
    } catch {
      // The visual theme still works when browser storage is unavailable.
    }
  }

  async function clearResearch() {
    if (!sessionId || isClearing || isUploading || pendingQuestionsRef.current > 0) return;
    setIsClearing(true);
    setUploadError(false);
    try {
      const nextSessionId = window.crypto.randomUUID();
      const createResponse = await fetch(`/api/documentos?sessionId=${encodeURIComponent(nextSessionId)}`);
      const createResult = await readJsonResponse(createResponse);
      if (!createResponse.ok) throw new Error(createResult.erro || "Não foi possível iniciar uma nova pesquisa.");

      const deleteResponse = await fetch(`/api/documentos?sessionId=${encodeURIComponent(sessionId)}`, {
        method: "DELETE"
      });
      const deleteResult = await readJsonResponse(deleteResponse);
      if (!deleteResponse.ok) throw new Error(deleteResult.erro || "Não foi possível encerrar a pesquisa.");

      setSessionId(nextSessionId);
      setDocuments(createResult.documentos);
      setMessages([]);
      setQuestion("");
      setIsAttachmentMenuOpen(false);
      setIsSidebarOpen(false);
      setUploadStatus("Pesquisa encerrada. Os documentos temporários foram removidos.");
      historyRef.current = [];
    } catch (error) {
      setUploadStatus(error.message || "Não foi possível limpar os documentos temporários.");
      setUploadError(true);
    } finally {
      setIsClearing(false);
    }
  }

  async function uploadFiles(fileList) {
    const files = [...fileList];
    if (!files.length) return;
    setIsAttachmentMenuOpen(false);
    if (pendingQuestionsRef.current > 0) {
      setUploadStatus("Aguarde a fila de perguntas terminar antes de enviar documentos.");
      setUploadError(true);
      return;
    }
    if (!sessionId) {
      setUploadStatus("Aguarde a preparação da pesquisa e tente novamente.");
      setUploadError(true);
      return;
    }
    if (files.reduce((total, file) => total + file.size, 0) > maxUploadBytes) {
      setUploadStatus("O tamanho total dos PDFs deve ser de no máximo 20 MB por envio.");
      setUploadError(true);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const formData = new FormData();
    formData.append("sessionId", sessionId);
    files.forEach((file) => formData.append("arquivos", file));
    setIsUploading(true);
    setUploadStatus("Enviando e preparando os documentos…");
    setUploadError(false);
    try {
      const response = await fetch("/api/upload", { method: "POST", body: formData });
      const result = await readJsonResponse(response);
      if (result.documentos) setDocuments(result.documentos);
      if (!response.ok) {
        const details = result.detalhes?.length ? ` ${result.detalhes.join(" ")}` : "";
        throw new Error(`${result.erro || "Falha ao enviar os arquivos."}${details}`);
      }
      const warnings = result.avisos?.length ? ` ${result.avisos.join(" ")}` : "";
      setUploadStatus(`${result.mensagem}${warnings}`);
    } catch (error) {
      setUploadStatus(error.message || "Não foi possível enviar os arquivos.");
      setUploadError(true);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function processQueuedQuestion(queuedQuestion) {
    try {
      const response = await fetch("/api/perguntar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: queuedQuestion.text,
          history: historyRef.current,
          sessionId: queuedQuestion.sessionId
        })
      });
      const result = await readJsonResponse(response);
      if (!response.ok) throw new Error(result.erro || "Não foi possível responder.");
      const reply = result.reply || result.resposta;
      if (!reply) throw new Error("A IA não retornou uma resposta.");
      setMessages((current) => insertReplyAfterQuestion(current, queuedQuestion.id, {
        id: window.crypto.randomUUID(),
        role: "assistant",
        text: reply,
        citations: result.citations || result.citacoes || []
      }));
      historyRef.current = [
        ...historyRef.current,
        { role: "user", content: queuedQuestion.text },
        { role: "assistant", content: reply }
      ].slice(-8);
    } catch (error) {
      setMessages((current) => insertReplyAfterQuestion(current, queuedQuestion.id, {
        id: window.crypto.randomUUID(),
        role: "assistant",
        text: error.message || "Não consegui conectar à IA. Confirme se o servidor está ativo e tente novamente."
      }));
    } finally {
      pendingQuestionsRef.current -= 1;
      setPendingQuestions(pendingQuestionsRef.current);
      if (pendingQuestionsRef.current === 0) questionInputRef.current?.focus();
    }
  }

  function sendQuestion(text = question) {
    const cleanQuestion = text.trim();
    if (!cleanQuestion || isUploading || isClearing) return;
    const queuedQuestion = {
      id: window.crypto.randomUUID(),
      text: cleanQuestion,
      sessionId
    };
    setIsSidebarOpen(false);
    setIsAttachmentMenuOpen(false);
    setMessages((current) => [...current, {
      id: queuedQuestion.id,
      role: "user",
      text: cleanQuestion
    }]);
    setQuestion("");
    if (questionInputRef.current) questionInputRef.current.style.height = "auto";
    pendingQuestionsRef.current += 1;
    setPendingQuestions(pendingQuestionsRef.current);
    void questionQueueRef.current.enqueue(() => processQueuedQuestion(queuedQuestion));
  }

  function handleSubmit(event) {
    event.preventDefault();
    sendQuestion();
  }

  function handleQuestionKeyDown(event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  const conversationQuestions = messages.reduce((questions, message, index) => {
    if (message.role === "user") questions.push({ message, index });
    return questions;
  }, []);

  return (
    <div className="app-shell">
      {isSidebarOpen && (
        <button
          className="sidebar-backdrop"
          type="button"
          aria-label="Fechar histórico"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}
      <aside
        className={`sidebar${isSidebarOpen ? " is-open" : ""}`}
        id="conversation-sidebar"
        aria-label="Histórico e documentos"
        aria-hidden={!isSidebarOpen}
      >
        <a className="brand" href="/" aria-label="Gemini IA, início">
          <span className="brand-mark" aria-hidden="true">G</span>
          <strong>Gemini IA</strong>
        </a>

        <section className="source-card history-card">
          <div className="section-heading">
            <div><p className="eyebrow">HISTÓRICO DE CONVERSA</p><h2>Perguntas</h2></div>
            <div className="document-actions">
              {(documents?.length > 0 || messages.length > 0) && (
                <button className="clear-session" type="button" onClick={clearResearch} disabled={isClearing || isUploading || pendingQuestions > 0}>
                  {isClearing ? "Limpando…" : "Nova conversa"}
                </button>
              )}
              <span className="count-pill">{conversationQuestions.length}</span>
            </div>
          </div>
          <ul className="history-list" aria-label="Perguntas desta conversa" aria-live="polite">
            {conversationQuestions.length
              ? conversationQuestions.map(({ message, index }) => (
                <li key={`question-${index}`}>
                  <button
                    className="history-item"
                    type="button"
                    title={message.text}
                    onClick={() => {
                      document.getElementById(`message-${index}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
                      setIsSidebarOpen(false);
                    }}
                  >
                    <span className="history-item-marker" aria-hidden="true">↳</span>
                    <span className="history-item-text">{message.text}</span>
                  </button>
                </li>
              ))
              : <li className="list-placeholder">As perguntas aparecerão aqui.</li>}
          </ul>
        </section>

        <div className="sidebar-note">
          <span className="shield-icon" aria-hidden="true">✓</span>
          <p>
            <strong>Contexto automático</strong><br />
            Se houver PDF, uso RAG; sem arquivo, respondo livremente.
          </p>
        </div>
        <div className="sidebar-footer">CONVERSA TEMPORÁRIA <span>·</span> PRIVADA</div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-leading">
            <button
              className="sidebar-toggle"
              type="button"
              aria-label={isSidebarOpen ? "Fechar histórico" : "Abrir histórico"}
              aria-expanded={isSidebarOpen}
              aria-controls="conversation-sidebar"
              onClick={() => setIsSidebarOpen((isOpen) => !isOpen)}
            >
              <span className="hamburger-icon" aria-hidden="true"><span /><span /><span /></span>
            </button>
            <div className="breadcrumb"><span>Conversa</span><span className="breadcrumb-divider">/</span><strong>Gemini IA</strong></div>
          </div>
          <div className="topbar-actions">
            <button
              className="theme-toggle"
              type="button"
              aria-label={`Ativar tema ${theme === "dark" ? "claro" : "escuro"}`}
              aria-pressed={theme === "dark"}
              onClick={toggleTheme}
            >
              <span aria-hidden="true">{theme === "dark" ? "☀" : "☾"}</span>
              <span className="theme-label">{theme === "dark" ? "Tema claro" : "Tema escuro"}</span>
            </button>
            <div className="secure-label"><span className="live-dot" /> Ambiente interno</div>
          </div>
        </header>

        <section className="conversation" aria-labelledby="page-title">
          {!messages.length && (
            <div className="welcome">
              <div className="sparkle" aria-hidden="true">✦</div>
              <p className="eyebrow">OLÁ, COMO POSSO AJUDAR?</p>
              <h1 id="page-title">Encontre respostas,<br /><span>sem complicação.</span></h1>
              <p className="welcome-copy">
                {documents?.length
                  ? "Envie uma pergunta sobre o PDF ou converse normalmente. Vou usar o documento como contexto."
                  : "Converse normalmente. Se você enviar um PDF, vou usá-lo como contexto para as respostas."}
              </p>
              <div className="suggestions" aria-label="Sugestões de pergunta">
                {suggestions.map(([icon, label, prompt]) => (
                  <button className="suggestion" type="button" key={label} onClick={() => sendQuestion(prompt)}>
                    <span>{icon}</span>{label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="messages" aria-live="polite" aria-label="Conversa">
            {messages.map((message, index) => (
              <article
                className={`message ${message.role}`}
                id={`message-${index}`}
                key={message.id || `${message.role}-${index}`}
              >
                {message.role === "assistant" && <span className="avatar" aria-label="Gemini IA">G</span>}
                <div className="message-content">
                  <div className="message-label">{message.role === "user" ? "Você" : "Gemini IA"}</div>
                  <div className="bubble">{message.text}</div>
                  {message.role === "assistant" && <CitationList citations={message.citations} />}
                </div>
              </article>
            ))}
          </div>
          {pendingQuestions > 0 && (
            <div className="typing-indicator" role="status">
              <span /><span /><span />
              <span>
                {pendingQuestions > 1
                  ? `Respondendo; ${pendingQuestions - 1} ${pendingQuestions === 2 ? "pergunta" : "perguntas"} na fila…`
                  : "Preparando uma resposta…"}
              </span>
            </div>
          )}
          <div ref={messagesEndRef} />
        </section>

        <footer className="composer-wrap">
          <input
            ref={fileInputRef}
            id="pdf-input"
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            disabled={isUploading || pendingQuestions > 0}
            onChange={(event) => uploadFiles(event.target.files)}
          />
          <div className="attachment-menu" id="attachment-menu" hidden={!isAttachmentMenuOpen}>
            <button
              className="attachment-option"
              type="button"
              disabled={!sessionId || isUploading || isClearing || pendingQuestions > 0}
              onClick={() => {
                setIsAttachmentMenuOpen(false);
                fileInputRef.current?.click();
              }}
            >
              <span className="attachment-option-icon" aria-hidden="true">PDF</span>
              <span className="attachment-option-copy">
                <strong>Enviar PDF</strong>
                <small>PDF · até 20 MB por envio</small>
              </span>
              <span className="attachment-option-arrow" aria-hidden="true">↗</span>
            </button>
          </div>
          <form className="composer" onSubmit={handleSubmit}>
            <button
              className={`attachment-toggle${isAttachmentMenuOpen ? " is-open" : ""}`}
              type="button"
              aria-label={isAttachmentMenuOpen ? "Fechar opções de anexo" : "Abrir opções de anexo"}
              aria-expanded={isAttachmentMenuOpen}
              aria-controls="attachment-menu"
              disabled={isUploading || isClearing || pendingQuestions > 0}
              onClick={() => setIsAttachmentMenuOpen((isOpen) => !isOpen)}
            >
              <span className="attachment-toggle-mark" aria-hidden="true">+</span>
            </button>
            <label htmlFor="question-input" className="visually-hidden">Escreva sua pergunta</label>
            <textarea
              ref={questionInputRef}
              id="question-input"
              rows="1"
              maxLength="2000"
              placeholder="Escreva sua pergunta..."
              required
              value={question}
              onChange={(event) => {
                setQuestion(event.target.value);
                event.target.style.height = "auto";
                event.target.style.height = `${Math.min(event.target.scrollHeight, 140)}px`;
              }}
              onKeyDown={handleQuestionKeyDown}
            />
            <button
              className="send-button"
              type="submit"
              aria-label={pendingQuestions > 0 ? "Adicionar pergunta à fila" : "Enviar pergunta"}
              disabled={!question.trim() || isUploading || isClearing}
            >
              <span>{pendingQuestions > 0 ? "Enfileirar" : "Enviar"}</span><span aria-hidden="true">↗</span>
            </button>
          </form>
          {uploadStatus && (
            <p className={`status-message composer-status${uploadError ? " is-error" : ""}`} role="status" aria-live="polite">
              {uploadStatus}
            </p>
          )}
          <p className="disclaimer">A IA pode cometer erros. Confira as fontes antes de tomar decisões importantes.</p>
        </footer>
      </main>
    </div>
  );
}
