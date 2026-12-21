import { test } from "node:test";
import assert from "node:assert/strict";
import { dedupeVenues, dropSessionUploads, speakerOrg } from "./speakerCore.mjs";

test("org from the bio next to a role", () => {
  const cases = [
    ["Alina Chan, Ph.D., is a scientific advisor and viral vector engineer at the Broad Institute of MIT & Harvard.", "Broad Institute of MIT"],
    ["Co-founder of 0xPARC & CEO of Lattice.", "0xPARC"],
    ["DC Posch is the cofounder of Daimo.", "Daimo"],
    ["Nevin Freeman is the Co-Founder and CEO of Reserve. The Reserve Protocol is a platform", "Reserve"],
    ["Nicolas is a co-founder of Ledger (https://www.ledger.com) - interested in making", "Ledger"],
    ["Albert Garreta is leading the cryptography research team at Nethermind. Formerly", "Nethermind"],
    ["Jesse Pollak is Creator of Base. Prior to Base, Jesse led", "Base"],
    ["Co-Founder, Optimism", "Optimism"],
    ["OP Labs", "OP Labs"],
  ];
  for (const [bio, org] of cases) assert.equal(speakerOrg(undefined, bio), org, bio);
});

test("company wins; unsure bios give nothing", () => {
  assert.equal(speakerOrg("B.Protocol", "Founder of something else"), "B.Protocol");
  assert.equal(speakerOrg(undefined, "Olivia Pedigo (b. 2000) is a Miami native 3D artist, animator"), undefined);
  assert.equal(speakerOrg(undefined, "A long-time member of Ethereum and builder of things"), undefined);
  assert.equal(speakerOrg(undefined, "Researcher"), undefined);
  assert.equal(speakerOrg(undefined, undefined), undefined);
});

test("an event name another one contains is dropped", () => {
  assert.deepEqual(dedupeVenues(["Devcon 7 SEA", "Devcon"]), ["Devcon 7 SEA"]);
  assert.deepEqual(dedupeVenues(["Devcon 7 SEA", "Base House", "ETHGlobal"]), ["Devcon 7 SEA", "Base House", "ETHGlobal"]);
  assert.deepEqual(dedupeVenues(["Swarm", "Swarmathon"]), ["Swarm", "Swarmathon"]);
});

test("job words and cut-off names are not orgs", () => {
  assert.equal(speakerOrg(undefined, "Head of Growth at Ethena Labs"), "Ethena Labs");
  assert.equal(speakerOrg(undefined, "Vice President of Business Development, Stability.AI"), undefined);
  assert.equal(speakerOrg(undefined, "Security Engineer Trail of Bits"), undefined);
  assert.equal(speakerOrg(undefined, "Pierre is an applied cryptography engineer at the Privacy and Scaling Explorations Team"), undefined);
  assert.equal(speakerOrg(undefined, "Puffer Finance Cofounder, CTO"), undefined);
  assert.equal(speakerOrg(undefined, "Former Protocol Engineer at MakerDAO. Focused on Spark"), "MakerDAO");
  assert.equal(speakerOrg("Research", undefined), undefined);
  assert.equal(speakerOrg("TBD", "EPF Fellow"), undefined);
});

test("a session's YouTube upload is not a second talk", () => {
  const session = "The challenges of leaving laboratory outbreaks to scientists";
  const upload = { title: "The challenges of leaving laboratory outbreaks to scientists by Alina Chan | Devcon SEA" };
  const other = { title: "Biosecurity panel | Devcon SEA" };
  assert.deepEqual(dropSessionUploads([session], [upload, other]), [other]);
  assert.deepEqual(dropSessionUploads(["Intro"], [{ title: "Intro to zk | ETHGlobal" }]), [{ title: "Intro to zk | ETHGlobal" }]);
  assert.deepEqual(dropSessionUploads([], [upload]), [upload]);
});
