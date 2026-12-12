# Sequenced Genomes Across the Tree of Life

*Data verified against live public APIs and portals (NCBI Datasets, GoaT, GTDB R232, Ensembl, UCSC Genome Browser, Darwin Tree of Life).*

---

## 1. How Many Species Have Been Sequenced?

There is no single fixed number because public databases count **total genome assemblies** (e.g., millions of SARS-CoV-2 or *E. coli* strains) separately from **unique species**, and because many uncultured microbes (metagenome-assembled genomes, or MAGs) have sequenced genomes without formal Linnaean species names.

### Summary by Domain of Life

| Domain / Group | Total Genome Assemblies (NCBI) | Curated Reference Species (NCBI RefSeq/Reference) | Broader Species / Cluster Counts (Specialized Trackers) |
| --- | --- | --- | --- |
| **Bacteria** | 4,351,806 | 22,936 | **189,801** species clusters (GTDB R232, from 878,998 genomes) |
| **Archaea** | 70,093 | 834 | **22,343** genomes (GTDB R232; several thousand species clusters) |
| **Eukaryota** | 76,011 | 26,050 | **54,168** species with assembly dates in GoaT (**10,577** chromosome/complete) |
| **Viruses** | 299,006 | 15,866 (RefSeq) | Tens of thousands of viral taxa / ICTV species |
| **Total (All Life)** | **~4,833,349** | **49,820** (cellular) + **15,866** (viral) | **~245,000+ species / species-level clusters** |

### Eukaryotic Breakdown (Unique Species)

| Taxonomic Group | NCBI Reference Species | GoaT Tracked Species (with `assembly_span`) |
| --- | --- | --- |
| **Eukaryota (All)** | **26,050** | **54,168** (with `assembly_date`; **10,577** chromosome/complete) |
| **Metazoa (Animals)** | 15,351 | 29,260 (incl. estimates/drafts) |
| — **Vertebrata** | 6,664 | 12,275 (Chordata) |
| &nbsp;&nbsp;&nbsp;• *Actinopterygii* (Ray-finned fish) | 2,713 | 3,792 |
| &nbsp;&nbsp;&nbsp;• *Aves* (Birds) | 2,032 | 2,824 |
| &nbsp;&nbsp;&nbsp;• *Mammalia* (Mammals) | 1,015 | 1,864 |
| — **Insecta** (Insects) | 6,106 | 12,841 |
| **Fungi** | 5,628 | 7,972 |
| **Viridiplantae (Plants)** | 4,145 | 64,404 (incl. GoaT taxonomic estimates; 4,145+ reference assemblies in NCBI) |

> **Why do NCBI and GoaT numbers differ?**
> - **NCBI `reference_only`** counts one representative/reference genome assembly per formally recognized NCBI species (`26,050` eukaryotes).
> - **GoaT (Genomes on a Tree)** aggregates INSDC submissions plus project-tracked assemblies (`54,168` eukaryotes with an `assembly_date`), and can also display estimated/inferred traits across the tree.
> - **GTDB (Genome Taxonomy Database)** re-clusters all quality-filtered bacterial and archaeal genomes (including uncultured MAGs) into uniform species-level clusters (`189,801` bacterial species clusters in Release R232).

---

## 2. Best Overview Sites ("Single Pane of Glass")

If you want a high-level overview of **what has been sequenced**, **progress across the Tree of Life**, and **interactive taxonomic trees**:

1. **GoaT — Genomes on a Tree** — <https://goat.genomehubs.org/>
   - **Best for:** Eukaryotic species overview & Earth BioGenome Project (EBP) progress.
   - **What it does:** Interactive taxonomic tree, progress arcs, assembly quality filters (contig/scaffold/chromosome/complete), and live search across all eukaryotic species.
2. **NCBI Datasets (Genome Portal)** — <https://www.ncbi.nlm.nih.gov/datasets/genome/>
   - **Best for:** The master public catalog of *all* sequenced genomes (Animals, Plants, Fungi, Bacteria, Archaea, Viruses).
   - **What it does:** Search by species, taxon, or BioProject; filter by reference status, assembly level, or annotation; download FASTA/GFF3/GenBank packages.
3. **GTDB — Genome Taxonomy Database** — <https://gtdb.ecogenomic.org/>
   - **Best for:** Complete overview of all **Bacteria & Archaea** (901,341 genomes in Release 11-RS232).
   - **What it does:** Interactive phylogenetic tree, phylum/class/order/family/genus/species counts, and downloadable species-representative metadata.
4. **GenomeArk** — <https://www.genomeark.org/>
   - **Best for:** High-quality, chromosome-level reference genomes from the **Earth BioGenome Project (EBP)**, **Vertebrate Genomes Project (VGP)**, and **Telomere-to-Telomere (T2T)** Consortium.

---

## 3. Where to View, Browse, and Search Sequenced Genomes

### A. Interactive Genome Browsers (Visualizing Chromosomes, Genes & Tracks)

| Browser | URL | Coverage | Best Used For |
| --- | --- | --- | --- |
| **UCSC Genome Browser** | <https://genome.ucsc.edu/> | **109** core species (239 assemblies) + thousands via **GenArk** hubs | Visualizing human, model organisms, conservation tracks, ENCODE, and custom hubs |
| **Ensembl** | <https://www.ensembl.org/> | **356** vertebrate species | Gene annotations, comparative genomics, variation, and regulation for vertebrates |
| **Ensembl Plants** | <https://plants.ensembl.org/> | **267** plant species | Crop & model plant genomes, synteny, gene trees |
| **Ensembl Fungi** | <https://fungi.ensembl.org/> | **1,499** fungal species | Fungal gene models & comparative genomics |
| **Ensembl Metazoa** | <https://metazoa.ensembl.org/> | **386** invertebrate species | Insects, worms, mollusks, and vectors |
| **Ensembl Protists** | <https://protists.ensembl.org/> | **236** protist species | Protozoa, algae, and parasites |
| **Ensembl Bacteria** | <https://bacteria.ensembl.org/> | Tens of thousands of bacterial strains | Bacterial genome browsing and gene comparisons |
| **NCBI Genome Data Viewer (GDV)** | <https://www.ncbi.nlm.nih.gov/gdv/> | Thousands of annotated RefSeq eukaryotes | Viewing RefSeq gene models, RNA-seq, and variation tracks directly on NCBI |

### B. Primary Public Sequence Archives (INSDC)

All three International Nucleotide Sequence Database Collaboration (INSDC) members mirror each other's public genome submissions daily:
- **NCBI (USA)** — <https://www.ncbi.nlm.nih.gov/genome/> & <https://www.ncbi.nlm.nih.gov/datasets/genome/>
- **ENA — European Nucleotide Archive (EMBL-EBI)** — <https://www.ebi.ac.uk/ena/browser/home>
- **DDBJ — DNA Data Bank of Japan** — <https://www.ddbj.nig.ac.jp/>

### C. Specialized & Biodiversity Consortia Portals

| Portal | URL | Focus |
| --- | --- | --- |
| **Earth BioGenome Project (EBP)** | <https://www.earthbiogenome.org/> | Umbrella network aiming to sequence all ~1.8M named eukaryotic species |
| **Darwin Tree of Life (DToL)** | <https://portal.darwintreeoflife.org/> | Sequencing all ~70,000 eukaryotic species of Britain & Ireland (**3,689+** assemblies submitted) |
| **Vertebrate Genomes Project (VGP)** | <https://vertebrategenomesproject.org/> | High-quality reference genomes for all ~70,000 vertebrate species |
| **JGI MycoCosm** | <https://mycocosm.jgi.doe.gov/> | Fungal genomics portal (thousands of annotated fungal genomes) |
| **JGI Phytozome** | <https://phytozome-next.jgi.doe.gov/> | Comparative plant genomics portal |
| **JGI PhycoCosm** | <https://phycocosm.jgi.doe.gov/> | Algal genomics portal |
| **JGI IMG/M** | <https://img.jgi.doe.gov/> | Integrated Microbial Genomes & Microbiomes |
| **BV-BRC** | <https://www.bv-brc.org/> | Bacterial and Viral Bioinformatics Resource Center (formerly PATRIC) |
| **NCBI Virus** | <https://www.ncbi.nlm.nih.gov/labs/virus/vssi/> | Search and download viral genomes (including SARS-CoV-2, influenza, phages) |
| **Wikipedia: List of sequenced eukaryotic genomes** | <https://en.wikipedia.org/wiki/List_of_sequenced_eukaryotic_genomes> | Historical & notable eukaryotic genome milestones |

---

## 4. How to Access the Complete List of All Sequenced Species

Because **over 215,000+ species/clusters** (including **26,050+ reference eukaryotes**, **189,801 bacterial species clusters**, and **15,866 RefSeq viruses**) have been sequenced, listing every single species in a static Markdown file is impractical. Instead, you can browse or export the **complete, live species lists** directly from these endpoints:

- **Browse all Eukaryotes interactively (GoaT):**
  <https://goat.genomehubs.org/search?query=tax_tree%282759%29%20AND%20tax_rank%28species%29%20AND%20assembly_date&result=taxon&taxonomy=ncbi>
- **Browse all Reference Genomes (NCBI Datasets):**
  <https://www.ncbi.nlm.nih.gov/datasets/genome/?reference_only=true>
- **Download full Bacteria & Archaea species list (GTDB R232 metadata TSV):**
  <https://gtdb.ecogenomic.org/downloads>
- **Download full Ensembl species list (JSON):**
  `curl -s "https://rest.ensembl.org/info/species?content-type=application/json"`
- **Download full UCSC Genome Browser species list (JSON):**
  `curl -s "https://api.genome.ucsc.edu/list/ucscGenomes"`
- **CLI (NCBI Datasets CLI):**
  ```bash
  datasets summary genome taxon eukaryota --reference --as-json-lines > eukaryotes_reference.jsonl
  ```

---

## 4b. Local SQLite Database (`data/genomes.db`)

A local SQLite database has been generated at `data/genomes.db` (64 MB) from NCBI RefSeq (`assembly_summary_refseq.txt`) and NCBI Taxonomy (`new_taxdump.tar.gz`) to power a Tree of Life phylogenetic visualization:

- **`species`** (**99,168** unique RefSeq species): `80,412` Bacteria, `14,845` Viruses, `2,442` Eukaryota, `1,415` Archaea (note: ~23,600 additional GenBank-only eukaryotic species are tracked in NCBI GenBank/GoaT). Includes `species_taxid`, `scientific_name`, full taxonomic lineage (`domain`, `kingdom`, `phylum`, `class`, `tax_order`, `family`, `genus`), `best_accession`, `assembly_level`, `genome_size_bp`, `gc_percent`, `total_gene_count`, `ncbi_url`, and `ftp_path`.
- **`taxa_nodes`** (**117,614** pruned Tree of Life nodes): `taxid`, `parent_taxid`, `rank`, `name`, and `species_count` (number of sequenced descendant species under each node) from `root (1)` down to every sequenced `species`.
- **`portals`** (**11** curated genome portals and browsers).

### Example Queries for Tree of Life Visualization

```sql
-- Top-level domains / realms under root (1) and cellular organisms (131567)
SELECT taxid, parent_taxid, rank, name, species_count
FROM taxa_nodes
WHERE parent_taxid IN (1, 131567)
ORDER BY species_count DESC;

-- Children of any clade (e.g. Eukaryota = 2759)
SELECT taxid, rank, name, species_count
FROM taxa_nodes
WHERE parent_taxid = 2759
ORDER BY species_count DESC;

-- Search a species and get its NCBI genome link
SELECT scientific_name, domain, phylum, class, best_accession, assembly_level, genome_size_bp, ncbi_url
FROM species
WHERE scientific_name LIKE 'Homo sapiens%';
```

---

## 5. Curated Directory of Landmark & Model Sequenced Species

Below is a representative list of major model organisms, crops, pathogens, and evolutionary landmarks across the Tree of Life, with direct links to view their genomes.

### Mammals (*Mammalia* — 1,015+ NCBI reference species)

| Common Name | Scientific Name | View / Browse Genome |
| --- | --- | --- |
| Human (T2T-CHM13 / GRCh38) | *Homo sapiens* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=hg38) · [Ensembl](https://www.ensembl.org/Homo_sapiens/Info/Index) · [NCBI](https://www.ncbi.nlm.nih.gov/datasets/genome/GCF_000001405.40/) |
| House Mouse | *Mus musculus* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=mm39) · [Ensembl](https://www.ensembl.org/Mus_musculus/Info/Index) · [NCBI](https://www.ncbi.nlm.nih.gov/datasets/genome/GCF_000001635.27/) |
| Norway Rat | *Rattus norvegicus* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=rn7) · [Ensembl](https://www.ensembl.org/Rattus_norvegicus/Info/Index) · [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/10116/) |
| Chimpanzee | *Pan troglodytes* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=panTro6) · [Ensembl](https://www.ensembl.org/Pan_troglodytes/Info/Index) · [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/9598/) |
| Rhesus Macaque | *Macaca mulatta* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=rheMac10) · [Ensembl](https://www.ensembl.org/Macaca_mulatta/Info/Index) |
| Domestic Dog | *Canis lupus familiaris* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=canFam6) · [Ensembl](https://www.ensembl.org/Canis_lupus_familiaris/Info/Index) |
| Domestic Cat | *Felis catus* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=felCat9) · [Ensembl](https://www.ensembl.org/Felis_catus/Info/Index) |
| Cattle | *Bos taurus* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=bosTau9) · [Ensembl](https://www.ensembl.org/Bos_taurus/Info/Index) |
| Pig | *Sus scrofa* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=susScr11) · [Ensembl](https://www.ensembl.org/Sus_scrofa/Info/Index) |
| Platypus | *Ornithorhynchus anatinus* | [Ensembl](https://www.ensembl.org/Ornithorhynchus_anatinus/Info/Index) · [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/9258/) |
| Blue Whale | *Balaenoptera musculus* | [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/9771/) · [GenomeArk](https://www.genomeark.org/genomeark-all/Balaenoptera_musculus.html) |

### Birds, Reptiles, Amphibians & Fish (5,600+ additional vertebrate reference species)

| Common Name | Scientific Name | View / Browse Genome |
| --- | --- | --- |
| Chicken | *Gallus gallus* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=galGal6) · [Ensembl](https://www.ensembl.org/Gallus_gallus/Info/Index) |
| Zebra Finch | *Taeniopygia guttata* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=taeGut2) · [Ensembl](https://www.ensembl.org/Taeniopygia_guttata/Info/Index) |
| Green Anole Lizard | *Anolis carolinensis* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=anoCar2) · [Ensembl](https://www.ensembl.org/Anolis_carolinensis/Info/Index) |
| Western Clawed Frog | *Xenopus tropicalis* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=xenTro10) · [Ensembl](https://www.ensembl.org/Xenopus_tropicalis/Info/Index) |
| Axolotl | *Ambystoma mexicanum* | [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/8296/) |
| Zebrafish | *Danio rerio* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=danRer11) · [Ensembl](https://www.ensembl.org/Danio_rerio/Info/Index) |
| Coelacanth | *Latimeria chalumnae* | [Ensembl](https://www.ensembl.org/Latimeria_chalumnae/Info/Index) · [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/7897/) |
| Great White Shark | *Carcharodon carcharias* | [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/13397/) |

### Invertebrates (*Metazoa* non-vertebrates — 8,600+ NCBI reference species)

| Common Name | Scientific Name | View / Browse Genome |
| --- | --- | --- |
| Fruit Fly | *Drosophila melanogaster* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=dm6) · [Ensembl Metazoa](https://metazoa.ensembl.org/Drosophila_melanogaster/Info/Index) · [FlyBase](https://flybase.org/) |
| Nematode Worm | *Caenorhabditis elegans* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=ce11) · [Ensembl Metazoa](https://metazoa.ensembl.org/Caenorhabditis_elegans/Info/Index) · [WormBase](https://wormbase.org/) |
| Malaria Mosquito | *Anopheles gambiae* | [Ensembl Metazoa](https://metazoa.ensembl.org/Anopheles_gambiae/Info/Index) · [VectorBase](https://vectorbase.org/) |
| Western Honey Bee | *Apis mellifera* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=apiMel2) · [Ensembl Metazoa](https://metazoa.ensembl.org/Apis_mellifera/Info/Index) |
| California Two-Spot Octopus | *Octopus bimaculoides* | [Ensembl Metazoa](https://metazoa.ensembl.org/Octopus_bimaculoides/Info/Index) · [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/37653/) |
| Sea Urchin | *Strongylocentrotus purpuratus* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=strPur2) · [Ensembl Metazoa](https://metazoa.ensembl.org/Strongylocentrotus_purpuratus/Info/Index) |

### Plants (*Viridiplantae* — 4,145+ NCBI reference species)

| Common Name | Scientific Name | View / Browse Genome |
| --- | --- | --- |
| Thale Cress | *Arabidopsis thaliana* | [Ensembl Plants](https://plants.ensembl.org/Arabidopsis_thaliana/Info/Index) · [TAIR](https://www.arabidopsis.org/) · [Phytozome](https://phytozome-next.jgi.doe.gov/) |
| Rice | *Oryza sativa* | [Ensembl Plants](https://plants.ensembl.org/Oryza_sativa/Info/Index) · [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/4530/) |
| Maize (Corn) | *Zea mays* | [Ensembl Plants](https://plants.ensembl.org/Zea_mays/Info/Index) · [MaizeGDB](https://www.maizegdb.org/) |
| Bread Wheat | *Triticum aestivum* | [Ensembl Plants](https://plants.ensembl.org/Triticum_aestivum/Info/Index) · [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/4565/) |
| Soybean | *Glycine max* | [Ensembl Plants](https://plants.ensembl.org/Glycine_max/Info/Index) · [Phytozome](https://phytozome-next.jgi.doe.gov/) |
| Tomato | *Solanum lycopersicum* | [Ensembl Plants](https://plants.ensembl.org/Solanum_lycopersicum/Info/Index) · [Sol Genomics](https://solgenomics.net/) |
| Black Cottonwood | *Populus trichocarpa* | [Ensembl Plants](https://plants.ensembl.org/Populus_trichocarpa/Info/Index) · [Phytozome](https://phytozome-next.jgi.doe.gov/) |
| *Chlamydomonas* (Green Alga) | *Chlamydomonas reinhardtii* | [Ensembl Plants](https://plants.ensembl.org/Chlamydomonas_reinhardtii/Info/Index) · [PhycoCosm](https://phycocosm.jgi.doe.gov/) |

### Fungi (5,628+ NCBI reference species)

| Common Name | Scientific Name | View / Browse Genome |
| --- | --- | --- |
| Baker's / Brewer's Yeast | *Saccharomyces cerevisiae* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=sacCer3) · [Ensembl Fungi](https://fungi.ensembl.org/Saccharomyces_cerevisiae/Info/Index) · [SGD](https://www.yeastgenome.org/) |
| Fission Yeast | *Schizosaccharomyces pombe* | [Ensembl Fungi](https://fungi.ensembl.org/Schizosaccharomyces_pombe/Info/Index) · [PomBase](https://www.pombase.org/) |
| Bread Mold | *Neurospora crassa* | [Ensembl Fungi](https://fungi.ensembl.org/Neurospora_crassa/Info/Index) · [MycoCosm](https://mycocosm.jgi.doe.gov/) |
| *Aspergillus nidulans* | *Aspergillus nidulans* | [Ensembl Fungi](https://fungi.ensembl.org/Aspergillus_nidulans/Info/Index) · [FungiDB](https://fungidb.org/) |
| *Candida albicans* | *Candida albicans* | [Ensembl Fungi](https://fungi.ensembl.org/Candida_albicans/Info/Index) · [CGD](http://www.candidagenome.org/) |

### Protists & Parasites (236+ in Ensembl Protists)

| Common Name | Scientific Name | View / Browse Genome |
| --- | --- | --- |
| Malaria Parasite | *Plasmodium falciparum* | [Ensembl Protists](https://protists.ensembl.org/Plasmodium_falciparum/Info/Index) · [PlasmoDB](https://plasmodb.org/) |
| Social Amoeba | *Dictyostelium discoideum* | [Ensembl Protists](https://protists.ensembl.org/Dictyostelium_discoideum/Info/Index) · [dictyBase](http://dictybase.org/) |
| *Trypanosoma brucei* | *Trypanosoma brucei* | [Ensembl Protists](https://protists.ensembl.org/Trypanosoma_brucei/Info/Index) · [TriTrypDB](https://tritrypdb.org/) |

### Bacteria, Archaea & Viruses (189,801+ Bacterial clusters, 834+ Archaeal ref species, 15,866+ RefSeq Viruses)

| Organism / Virus | Scientific Name | View / Browse Genome |
| --- | --- | --- |
| *E. coli* (K-12) | *Escherichia coli* | [Ensembl Bacteria](https://bacteria.ensembl.org/Escherichia_coli_str_k_12_substr_mg1655_gca_000005845/Info/Index) · [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/562/) · [GTDB](https://gtdb.ecogenomic.org/) |
| *Bacillus subtilis* | *Bacillus subtilis* | [Ensembl Bacteria](https://bacteria.ensembl.org/) · [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/1423/) |
| *Mycobacterium tuberculosis* | *Mycobacterium tuberculosis* | [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/1773/) · [BV-BRC](https://www.bv-brc.org/) |
| *Mycoplasma genitalium* | *Mycoplasma genitalium* | [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/2097/) |
| *Methanocaldococcus jannaschii* (Archaea) | *Methanocaldococcus jannaschii* | [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/2190/) · [GTDB](https://gtdb.ecogenomic.org/) |
| *Haloferax volcanii* (Archaea) | *Haloferax volcanii* | [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/2246/) |
| SARS-CoV-2 | *Severe acute respiratory syndrome coronavirus 2* | [UCSC](https://genome.ucsc.edu/cgi-bin/hgTracks?db=wuhCor1) · [NCBI Virus](https://www.ncbi.nlm.nih.gov/labs/virus/vssi/#/virus?SeqType_s=Nucleotide&VirusLineage_ss=SARS-CoV-2,%20taxid:2697049) |
| Bacteriophage Lambda | *Escherichia virus Lambda* | [NCBI](https://www.ncbi.nlm.nih.gov/datasets/taxonomy/10710/) |
