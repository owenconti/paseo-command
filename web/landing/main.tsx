import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowRight, ArrowUpRight, ChevronDown } from "lucide-react";
import kite from "../src/brand/kite.svg";
import { rovingKeyDown } from "../src/focus";
import overview from "./shots/overview.jpg";
import session from "./shots/session.jpg";
import dispatch from "./shots/dispatch.jpg";
import "./landing.css";

const source = "https://github.com/owenconti/paseo-command";
const tour = [
  { title: "Overview", image: overview,
    alt: "Kiteford groups pending questions and approvals above unread replies and recent sessions.",
    caption: "See who needs a decision, then open that conversation. Reading the overview leaves replies unread." },
  { title: "New agent", image: dispatch,
    alt: "A new task with controls for the host, checkout, agent provider and model.",
    caption: "Pick a machine and a project. Work in the checkout or give the agent a separate Git worktree." },
  { title: "Conversation", image: session,
    alt: "A conversation about a checkout fix, with the test results and adjacent file and agent tabs.",
    caption: "Check the result, open the changed files or send a follow-up while the other agents keep working." },
];

const questions = [
  ["What do I need to install?", "Kiteford runs on Apple silicon Macs with macOS 14 or later. It includes Node and the Paseo CLI and daemon. Install and sign in to the coding providers you want to use, such as Claude Code or Codex."],
  ["What happens to projects I already have?", "Kiteford connects to your running Paseo daemon and its registered hosts. The app keeps the original storage keys and data folder for people upgrading from Paseo Command."],
  ["Where does the work happen?", "Each agent runs on its selected machine. The local interface listens on this Mac by default. Model providers receive the requests you send them. Optional integrations are controlled in Settings."],
  ["How do I start?", "Open Kiteford and choose Add project to open a folder or clone a repository. Choose New agent, select the folder and send the first message. Press ⌘K to find commands or switch sessions."],
];

function Tour() {
  const [index, select] = useState(0);
  const slide = tour[index];
  return (
    <section aria-label="Product tour" className="tour">
      <div role="tablist" aria-label="Explore Kiteford" onKeyDown={e => rovingKeyDown(e, select)}>
        {tour.map(({ title }, i) => (
          <button type="button" role="tab" key={title} id={"tab-" + i} aria-controls="preview"
            tabIndex={i === index ? 0 : -1} aria-selected={index === i} onClick={() => select(i)}>
            {title}
          </button>
        ))}
      </div>
      <figure id="preview" role="tabpanel" aria-labelledby={"tab-" + index}>
        <a href={slide.image} target="_blank" rel="noreferrer" aria-label={"View " + slide.title + " at full size"}>
          <img src={slide.image} width="1280" height="844" alt={slide.alt} />
        </a>
        <figcaption>{slide.caption}</figcaption>
      </figure>
    </section>
  );
}

function Page() {
  return (
    <>
      <header>
        <a href="/" className="wordmark"><img src={kite} alt="" width="28" height="28" />Kiteford</a>
        <nav aria-label="Resources">
          <a href="#setup">Setup</a>
          <a href={source}>GitHub <ArrowUpRight /></a>
        </nav>
      </header>
      <main>
        <section className="welcome">
          <h1>One desk for all your <em>coding agents.</em></h1>
          <div>
            <p>Start work across repositories and machines. Answer questions, review changes and pick up the next conversation in one window.</p>
            <div className="links">
              <a className="launch" href="/">Open Kiteford <ArrowRight /></a>
              <a href={source + "/releases/latest"}>Mac releases <ArrowUpRight /></a>
            </div>
          </div>
        </section>
        <Tour />
        <section className="details" id="setup">
          <h2>Getting started</h2>
          <div>{questions.map(([title, text], index) =>
            <details key={title} open={index === 0}>
              <summary>{title} <ChevronDown size={17} /></summary>
              <p>{text}</p>
            </details>)}
          </div>
        </section>
      </main>
      <footer><span>Kiteford</span><a href={source + "/blob/main/README.md"}>Read the guide <ArrowUpRight /></a></footer>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Page />);
