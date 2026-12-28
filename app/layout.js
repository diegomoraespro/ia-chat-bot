import "../static/styles.css";

export const metadata = {
  title: "Gemini IA",
  description: "Converse com a IA sobre seus documentos PDF."
};

export default function RootLayout({ children }) {
  return (
    <html lang="pt-BR" data-theme="light">
      <body>{children}</body>
    </html>
  );
}
