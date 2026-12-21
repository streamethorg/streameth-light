// The subjects /topics lists, and how a video is matched to them. Videos
// carry no reliable topic of their own: the LLM `autoLabels` only ever
// covered StreamETH-hosted sessions (gone with Livepeer Studio, Dec 2026),
// and YouTube tags are channel-wide keyword stuffing ("love", "free",
// "ethdenver 2024"). So scripts/build-db.mjs matches each video's title
// against this curated list instead. Too-broad words ("blockchain",
// "ethereum", "web3", "crypto") are deliberately not topics: nearly every
// video would carry them.
// Plain JS so the build script can import it without the Next toolchain,
// like lib/autoLabels.mjs.

/** @type {{ name: string; match: RegExp }[]} */
export const TOPIC_VOCABULARY = [
  { name: "Zero-knowledge proofs", match: /zero[- ]?knowledge|\bzk|\bzkps?\b|\bsnarks?\b|\bstarks?\b|\bplonk|\bhalo ?2\b|\bcircom\b|\bnoir\b/i },
  { name: "Rollups", match: /\broll-?ups?\b|optimistic rollup/i },
  { name: "Layer 2", match: /\bl2s?\b|layer[- ]?2\b|layer two|\bop stack\b|superchain|arbitrum|optimism\b/i },
  { name: "Sequencers & based rollups", match: /sequenc(er|ing)|based rollups?|preconf(irmation)?s?\b/i },
  { name: "Scaling", match: /\bscal(ing|ability|able)\b|sharding/i },
  { name: "Data availability", match: /data availability|\bblobs?\b|eip-?4844|proto-?danksharding|danksharding|peer ?das\b|celestia|eigen ?da\b/i },
  { name: "MEV", match: /\bmev\b|maximal extractable|proposer[- ]builder|\bpbs\b|block ?build(er|ers|ing)\b|flashbots|order ?flow/i },
  { name: "Staking", match: /\bstak(e|ing|ers?)\b|validators?\b/i },
  { name: "Liquid staking", match: /liquid stak|\blsts?\b|\blido\b|rocket ?pool/i },
  { name: "Restaking", match: /restak|eigen ?layer/i },
  { name: "Running a node", match: /solo stak|home stak|run(ning)? (a|your own) (node|validator)|node operators?|client diversity/i },
  { name: "Consensus", match: /consensus|proof[- ]of[- ]stake|\bpos\b|finality|casper|beacon chain|fork[- ]choice/i },
  { name: "Ethereum clients", match: /execution clients?|consensus clients?|\bgeth\b|nethermind|\bbesu\b|erigon|\breth\b|lighthouse|\bprysm\b|\bteku\b|lodestar|nimbus/i },
  { name: "Protocol upgrades", match: /\bpectra\b|fusaka|dencun|glamsterdam|shapella|hard ?forks?\b|\beips?\b|\beip-?\d+|the merge\b|network upgrades?/i },
  { name: "Ethereum roadmap", match: /roadmap|the (surge|verge|purge|splurge|scourge)\b|endgame/i },
  { name: "Statelessness & Verkle", match: /verkle|stateless|state expiry|state growth|history expiry/i },
  { name: "Light clients", match: /light ?clients?|portal network|helios\b/i },
  { name: "EVM", match: /\bevm\b|ethereum virtual machine|\beof\b|opcodes?/i },
  { name: "Solidity", match: /solidity/i },
  { name: "Vyper", match: /\bvyper\b/i },
  { name: "Rust", match: /\brust\b/i },
  { name: "Smart contracts", match: /smart[- ]?contracts?/i },
  { name: "Developer tooling", match: /foundry|hardhat|\btooling\b|developer tools|dev ?tools|\bsdks?\b|devex|developer experience|\bviem\b|ethers\.?js|scaffold-?eth/i },
  { name: "Security", match: /\bsecurity\b|exploits?\b|vulnerabilit|\bhacks?\b|hacked|reentrancy|phishing|drainers?/i },
  { name: "Audits & formal verification", match: /\baudit(s|ing|ors?)?\b|formal(ly)? verif|fuzz(ing|er)?\b|symbolic execution|certora/i },
  { name: "Account abstraction", match: /account abstraction|erc-?4337|eip-?7702|smart (accounts?|wallets?)|paymasters?|session keys/i },
  { name: "Wallets", match: /wallets?\b|metamask|seed phrase|key management|social recovery|passkeys?|self[- ]custody/i },
  { name: "UX & design", match: /\bux\b|user experience|usability|\bui\b|user interface|product design|onboarding/i },
  { name: "Identity", match: /identity|\bdids?\b|self[- ]sovereign|\bssi\b|verifiable credentials?|attestations?|\beas\b/i },
  { name: "ENS", match: /\bens\b|ethereum name service/i },
  { name: "Proof of personhood", match: /personhood|sybil|worldcoin|world id|proof of humanity|gitcoin passport/i },
  { name: "Privacy", match: /privacy|private (transactions?|payments?)|surveillance|anonymity|tornado cash|\bmixers?\b|stealth address/i },
  { name: "Cryptography", match: /cryptograph|encryption|elliptic curve|signatures?\b|hash functions?|commitments? schemes?|lattice/i },
  { name: "MPC", match: /\bmpc\b|multi-?party computation|threshold (signatures?|cryptography)/i },
  { name: "FHE", match: /\bfhe\b|homomorphic/i },
  { name: "Trusted hardware (TEEs)", match: /\btees?\b|trusted execution|\bsgx\b|secure enclaves?/i },
  { name: "Post-quantum", match: /quantum/i },
  { name: "Cypherpunk", match: /cypherpunk/i },
  { name: "DeFi", match: /\bdefi\b|decentrali[sz]ed finance/i },
  { name: "DEXs & AMMs", match: /\bdex(s|es)?\b|\bamms?\b|automated market makers?|uniswap|curve finance|balancer|cow ?swap|order ?books?/i },
  { name: "Lending", match: /lending|borrow(ing)?\b|\baave\b|compound finance|morpho|money markets?/i },
  { name: "Stablecoins", match: /stable ?coins?|\busdc\b|\busdt\b|\bdai\b|tether/i },
  { name: "Payments", match: /payments?\b/i },
  { name: "Real-world assets", match: /real[- ]world assets?|\brwas?\b|tokeni[sz]/i },
  { name: "Liquidity & market structure", match: /liquidity|market mak(er|ers|ing)|\bperps?\b|perpetuals?|derivatives|options trading/i },
  { name: "Prediction markets", match: /prediction markets?|polymarket|futarchy/i },
  { name: "Tokenomics", match: /tokenomics|token economics|crypto-?economics|token engineering|mechanism design|game theory|incentive design/i },
  { name: "Institutions & TradFi", match: /institution(al|s)|tradfi|\bbanks?\b|banking|wall street|\betfs?\b|asset managers?|capital markets/i },
  { name: "Regulation & policy", match: /regulat|\bpolicy\b|policymakers?|legal\b|\blaws?\b|\bsec\b|\bmica\b|compliance|clarity act|genius act|lawyers?/i },
  { name: "DAOs", match: /\bdaos?\b|decentrali[sz]ed autonomous/i },
  { name: "Governance", match: /governance|voting|\bvotes?\b/i },
  { name: "Public goods", match: /public goods|quadratic funding|retro ?(active )?pgf|retroactive|gitcoin grants|\bgrants?\b|funding (open source|public)/i },
  { name: "Open source", match: /open[- ]source|free software|\bfoss\b/i },
  { name: "NFTs", match: /\bnfts?\b|non[- ]fungible|erc-?721|erc-?1155/i },
  { name: "Gaming", match: /gaming|\bgames?\b|gamefi|autonomous worlds|on-?chain games?/i },
  { name: "Art & culture", match: /\bart\b|\bartists?\b|crypto ?art|music|culture|creators?\b|creator economy/i },
  { name: "AI", match: /\bai\b|artificial intelligence|machine learning|\bllms?\b|\bgpt|neural|\bml\b/i },
  { name: "AI agents", match: /\bagents?\b|agentic/i },
  { name: "DePIN", match: /depin|physical infrastructure/i },
  { name: "Decentralized storage", match: /\bipfs\b|filecoin|arweave|ethswarm|swarm storage|decentrali[sz]ed storage/i },
  { name: "Oracles", match: /\boracles?\b/i },
  { name: "Interoperability & bridges", match: /interop|cross[- ]?chain|\bbridges?\b|chain abstraction|\bibc\b/i },
  { name: "Intents", match: /\bintents?\b|solvers?\b/i },
  { name: "Bitcoin", match: /bitcoin|\bbtc\b|lightning network/i },
  { name: "Solana", match: /solana/i },
  { name: "Cosmos", match: /\bcosmos\b/i },
  { name: "Polkadot", match: /polkadot|substrate/i },
  { name: "P2P networking", match: /\bp2p\b|peer[- ]?to[- ]?peer|peer2peer|libp2p|gossip ?sub|devp2p|networking layer/i },
  { name: "Censorship resistance", match: /censorship/i },
  { name: "Decentralization", match: /decentrali[sz]ation/i },
  { name: "Decentralized social", match: /farcaster|lens protocol|decentrali[sz]ed social|desoc|socialfi|\bnostr\b/i },
  { name: "DeSci", match: /desci|decentrali[sz]ed science/i },
  { name: "ReFi & climate", match: /\brefi\b|regenerative|climate|carbon|sustainab/i },
  { name: "Network states & pop-up cities", match: /network states?|zuzalu|pop-?up cit(y|ies)|zu(village|connect|thailand)/i },
  { name: "Data & indexing", match: /analytics|\bdune\b|indexing|indexers?\b|the graph\b|subgraphs?/i },
  { name: "Education", match: /education|tutorial|for beginners|explained|\b101\b|crash course|workshop/i },
  { name: "Hackathons", match: /hackathon|buidlathon|hacker ?house|bounty|bounties|project demos?|demo day/i },
  { name: "Startups & venture", match: /venture|\bvcs?\b|fundrais|start-?ups?\b|founders?\b|go-to-market|product[- ]market fit/i },
  { name: "Community building", match: /community building|developer relations|\bdevrel\b|ecosystem growth/i },
];

/** Smallest number of videos a topic needs before /topics lists it. */
export const MIN_TOPIC_VIDEOS = 3;

/**
 * @param {string} name
 * @returns {string}
 */
export function slugifyTopic(name) {
  return (
    name
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "topic"
  );
}

/**
 * The vocabulary topics a video is about, from its title. Titles name the
 * subject far more reliably than tags or descriptions, which repeat the
 * channel's boilerplate on every upload.
 * @param {string} title
 * @returns {string[]} topic names, vocabulary order
 */
export function matchTopics(title) {
  return TOPIC_VOCABULARY.filter((t) => t.match.test(title ?? "")).map((t) => t.name);
}
