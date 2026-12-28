/**
 * The voice models that OpenLog can download. This list is the only place that describes a model:
 * the settings screen, the download and the speech engine all read it.
 *
 * To add a model:
 * 1. Pick a sherpa-onnx export on Hugging Face and copy the commit hash of the version to ship.
 * 2. List only the files the engine needs, with each file's size and SHA-256. The Hugging Face
 *    API gives both: https://huggingface.co/api/models/<repository>?blobs=true
 *    Files that are not in Git LFS (such as tokens.txt) show no SHA-256 there: download the file
 *    at that commit and hash it yourself.
 * 3. Measure the peak memory of the model on a phone, and set `recommendedMemoryGB` to about three
 *    times that. The system and other apps need the rest.
 *
 * The URLs are public and the files are open models, so nothing here is secret. The commit hash
 * and the checksums stop anyone from changing a file that a user downloads.
 */

export interface ModelFile {
  readonly name: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface TranscriptionModel {
  /** Stable ID. It names the model's folder on the phone, so it must never change. */
  readonly id: string;
  readonly name: string;
  readonly maker: string;
  /** One short line about what the model is good at. */
  readonly summary: string;
  /** Short points for the model's details sheet. Each point is one short sentence. */
  readonly highlights: readonly string[];
  readonly license: string;
  /** How sherpa-onnx runs the model. */
  readonly engine: "nemo_transducer" | "whisper";
  /** The longest piece of audio that the model reads at once. Whisper reads at most 30 seconds. */
  readonly maxSegmentSeconds: number;
  /** A phone with less memory gets a warning. This is the size that phones are sold with. */
  readonly recommendedMemoryGB: number;
  readonly repository: string;
  /** A Hugging Face commit hash, so the files never change after a release. */
  readonly revision: string;
  readonly files: readonly ModelFile[];
}

export const TRANSCRIPTION_MODELS: readonly TranscriptionModel[] = [
  {
    id: "parakeet-unified-en-0.6b-int8",
    name: "Parakeet Unified English",
    maker: "NVIDIA",
    summary: "Recommended · English",
    highlights: [
      "Fast and accurate for English.",
      "Adds punctuation and capital letters.",
      "Knows English only. For other languages, use another model.",
    ],
    license: "NVIDIA Open Model License",
    engine: "nemo_transducer",
    maxSegmentSeconds: 60,
    recommendedMemoryGB: 6,
    repository: "csukuangfj2/sherpa-onnx-nemo-parakeet-unified-en-0.6b-int8-non-streaming",
    revision: "8c3a10fb13408c7a7054f6898958bf1c64a8d6c7",
    files: [
      {
        name: "encoder.int8.onnx",
        bytes: 654_040_552,
        sha256: "6716910b7a0833997fec7a410494c995d70124001a0e9b66d6370d6aced577e0",
      },
      {
        name: "decoder.int8.onnx",
        bytes: 7_257_753,
        sha256: "a5e223392c90e75f8144cdb5eb95af7625db389e39edef2bd1a9c872b3298fe6",
      },
      {
        name: "joiner.int8.onnx",
        bytes: 1_735_860,
        sha256: "869f43f7d24595c55581ad3bf249a935fb8a71389fbdaa7504b9f46f93140f8a",
      },
      {
        name: "tokens.txt",
        bytes: 8_952,
        sha256: "dc0b4584ab2e4ddbf888425c076c61b736e7356a015250db7d307e6f1a8188ff",
      },
    ],
  },
  {
    id: "parakeet-tdt-0.6b-v3-int8",
    name: "Parakeet TDT 0.6B v3",
    maker: "NVIDIA",
    summary: "Fast · 25 European languages",
    highlights: [
      "Stays fast on long voice notes.",
      "Knows 25 European languages and finds the language by itself.",
      "Adds punctuation and capital letters.",
    ],
    license: "CC BY 4.0",
    engine: "nemo_transducer",
    maxSegmentSeconds: 60,
    recommendedMemoryGB: 6,
    repository: "csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8",
    revision: "47ae16ffe8296c615b38407145d645adf5f9e8c0",
    files: [
      {
        name: "encoder.int8.onnx",
        bytes: 653_312_901,
        sha256: "269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8",
      },
      {
        name: "decoder.int8.onnx",
        bytes: 11_845_274,
        sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5",
      },
      {
        name: "joiner.int8.onnx",
        bytes: 6_355_277,
        sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98",
      },
      {
        name: "tokens.txt",
        bytes: 93_939,
        sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
      },
    ],
  },
  {
    id: "whisper-large-v3-turbo-int8",
    name: "Whisper Large v3 Turbo",
    maker: "OpenAI",
    summary: "Accurate · 99 languages",
    highlights: [
      "Accurate with accents and background noise.",
      "Knows 99 languages and finds the language by itself.",
      "Slower than Parakeet on long voice notes.",
    ],
    license: "MIT",
    engine: "whisper",
    maxSegmentSeconds: 28,
    recommendedMemoryGB: 6,
    repository: "csukuangfj/sherpa-onnx-whisper-turbo",
    revision: "2ca6ff69fc878651b770880507669577ac41c2ff",
    files: [
      {
        name: "turbo-encoder.int8.onnx",
        bytes: 674_716_297,
        sha256: "b02dcdf54f348741e93fe732b67d933c8dcb6735655f710640143081db38878b",
      },
      {
        name: "turbo-decoder.int8.onnx",
        bytes: 361_080_764,
        sha256: "20accd02388482eb3a46bd615631adfdc85e1eb2c7db9ea3f02a40ffe6b81547",
      },
      {
        name: "turbo-tokens.txt",
        bytes: 816_730,
        sha256: "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126",
      },
    ],
  },
];

export function findTranscriptionModel(id: string): TranscriptionModel | undefined {
  return TRANSCRIPTION_MODELS.find((model) => model.id === id);
}

export function modelFileUrl(model: TranscriptionModel, file: ModelFile): string {
  return `https://huggingface.co/${model.repository}/resolve/${model.revision}/${file.name}`;
}

export function modelBytes(model: TranscriptionModel): number {
  return model.files.reduce((total, file) => total + file.bytes, 0);
}

/** "670 MB" or "1.0 GB", in the decimal units that Android shows for storage. */
export function formatModelSize(model: TranscriptionModel): string {
  const megabytes = modelBytes(model) / 1_000_000;
  return megabytes >= 1000 ? `${(megabytes / 1000).toFixed(1)} GB` : `${Math.round(megabytes)} MB`;
}
