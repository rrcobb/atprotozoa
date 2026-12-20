// Each step: q, options [text, isRight], why. Option order is shuffled at play time.
export const LEVELS = [
  { name: "Taenia saginata, the beef tapeworm", scale: "metres long",
    steps: [
      { q: "You are a cysticercus in undercooked beef. How do you get in?", o: [["Be eaten as a live cyst in rare meat", 1], ["Burrow through the foot", 0], ["Ride a mosquito bite", 0]],
        why: "Taenia saginata infects people who eat raw or undercooked beef containing cysticerci. Skin penetration is hookworm; mosquitoes are filaria and malaria." },
      { q: "Stomach acid and bile arrive. Your move?", o: [["Evaginate the scolex once bile signals the small intestine", 1], ["Encyst in the stomach wall", 0], ["Release toxins at once", 0]],
        why: "Bile and enzymes trigger the cyst to evert its scolex, which then attaches in the jejunum." },
      { q: "You are anchored. How do you feed?", o: [["Absorb nutrients through the tegument; you have no gut", 1], ["Digest cells with enzymes in your mouth", 0], ["Suck blood with a stylet", 0]],
        why: "Cestodes have no digestive tract and absorb pre-digested nutrients across the tegument. Slowly, he gets thinner." } ] },
  { name: "Ascaris lumbricoides, the giant roundworm", scale: "tens of centimetres",
    steps: [
      { q: "You are an egg. Where do you have to be swallowed from?", o: [["Faecal-contaminated soil or food", 1], ["Pork muscle", 0], ["Fresh water snails", 0]],
        why: "Ascaris is transmitted by the faecal-oral route via embryonated eggs." },
      { q: "Your larvae hatch in the gut. The intestine is a dead end for development. What next?", o: [["Cross the gut wall, go via blood to the lungs, climb the airway and be swallowed again", 1], ["Stay put and mature", 0], ["Enter the brain", 0]],
        why: "The Ascaris larval lung migration (Loeffler syndrome in the host) is required before adults mature in the small intestine." },
      { q: "Mature and heavy, you can hurt him. Which classic complication?", o: [["A bolus of worms obstructing the small bowel", 1], ["Megacolon", 0], ["Pernicious anaemia", 0]],
        why: "Heavy burdens cause intestinal obstruction; worms can also wander into the bile duct." } ] },
  { name: "Entamoeba histolytica, the amoeba", scale: "about 20 micrometres",
    steps: [
      { q: "You are a cyst. What survives the stomach?", o: [["The cyst wall; excystation happens in the small intestine", 1], ["The trophozoite form", 0], ["A flagellum", 0]],
        why: "Cysts are the infectious, acid-resistant stage; trophozoites are fragile and do not survive outside the host." },
      { q: "In the colon, how do you invade the mucosa?", o: [["Kill host cells on contact and eat the debris, digging flask-shaped ulcers", 1], ["Fuse with enterocytes", 0], ["Wait for antibiotics to clear competition", 0]],
        why: "Amoebic colitis shows flask-shaped ulcers. The trophozoite lyses cells (hence histolytica)." },
      { q: "You reach the portal blood. Where do you set up a second colony?", o: [["Liver, as an abscess", 1], ["Spleen", 0], ["Thyroid", 0]],
        why: "The portal vein drains the colon to the liver, so amoebic liver abscess is the classic extra-intestinal disease." } ] },
  { name: "Helicobacter pylori, the stomach bacterium", scale: "3 micrometres",
    steps: [
      { q: "The stomach is pH 1–2. How do you live there?", o: [["Make urease, turning urea into ammonia to buffer a pocket around you", 1], ["Hide inside a spore", 0], ["Wait for a proton pump inhibitor", 0]],
        why: "Urease is the H. pylori survival trick and also the basis of the urea breath test." },
      { q: "Mucus is thick and flowing. Where do you settle?", o: [["Swim with flagella through the mucus to sit at the epithelium", 1], ["Float in the lumen", 0], ["Enter the bloodstream", 0]],
        why: "Helical shape and flagella let it corkscrew through mucus to the gastric epithelium, where the pH is near neutral." },
      { q: "Decades of colonisation. What is the long-term host outcome?", o: [["Gastritis, peptic ulcer, and in some hosts gastric cancer", 1], ["Hepatitis", 0], ["Goitre", 0]],
        why: "H. pylori is a class 1 carcinogen. Barry Marshall and Robin Warren won the 2005 Nobel for linking it to ulcers." } ] },
  { name: "a bacteriophage that has to find the gut flora first", scale: "100 nanometres",
    steps: [
      { q: "You are a virus that infects only bacteria. What is your target in the host?", o: [["His resident gut bacteria, e.g. E. coli", 1], ["His epithelial cells", 0], ["His white blood cells", 0]],
        why: "Phages do not infect human cells. They kill bacteria, which is why phage therapy is a real field." },
      { q: "You are bound to a bacterial receptor. How do you get your genome in?", o: [["Inject it through the cell envelope with your tail", 1], ["Wait to be endocytosed", 0], ["Fuse your envelope", 0]],
        why: "Tailed phages adsorb to receptors and inject DNA, leaving the capsid outside." },
      { q: "Lytic or lysogenic: you want to maximise bacterial death now.", o: [["Lytic: replicate, assemble, burst the cell", 1], ["Lysogenic: integrate as a prophage and wait", 0], ["Pseudolysogeny: do nothing", 0]],
        why: "Lysis releases progeny. Lysogeny is stealthy persistence; some prophages carry toxin genes (e.g. cholera toxin)." } ] },
  { name: "a prion", scale: "no genome at all",
    steps: [
      { q: "You are a misfolded protein (PrPSc). What do you convert?", o: [["Normal host PrPC, templating its misfolding", 1], ["Host DNA", 0], ["Host mitochondria", 0]],
        why: "The protein-only hypothesis (Prusiner, Nobel 1997): PrPSc recruits and refolds the normal cellular prion protein." },
      { q: "Antibiotics, UV and standard autoclave cycles are thrown at you. Why do you survive?", o: [["No nucleic acid to damage, and a very stable beta-sheet structure", 1], ["You hide in a capsule", 0], ["You mutate rapidly", 0]],
        why: "Prions resist normal sterilisation, which is why neurosurgical instruments need special protocols." },
      { q: "Final blow. Where, and how fast?", o: [["The brain: spongiform change, over years of incubation", 1], ["The lungs, within a day", 0], ["The skin, within a week", 0]],
        why: "Prion diseases such as CJD are fatal neurodegeneration with long incubation. Since the host was gone within the decade anyway, the real lesson is that biology on this scale is patient." } ] }
];
