/*
 * Minimal C bridge over libtinyasr.a for finalrouter built-in STT.
 * Usage:
 *   tinyasr_cli transcribe --asr <model.tzf> --vad <silero_vad.onnx> [--para <tinypar.tpar>] --lang <code> --pcm <audio.f32> [--threads N] [--beam N]
 *   tinyasr_cli detect --lid <tinylid.bin> --vad <silero_vad.onnx> --pcm <audio.f32> --langs <en,ur,hi,...>
 *   tinyasr_cli info --asr <model.tzf> --vad <silero_vad.onnx>
 *   tinyasr_cli version
 *
 * Outputs a single JSON line to stdout.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include "tinyasr.h"
#include "tinylid.h"

static float *read_f32_file(const char *path, size_t *out_count) {
    FILE *f = fopen(path, "rb");
    if (!f) return NULL;
    fseek(f, 0, SEEK_END);
    long sz = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (sz <= 0 || (sz % (long)sizeof(float)) != 0) {
        fclose(f);
        return NULL;
    }
    size_t count = (size_t)sz / sizeof(float);
    float *buf = (float *)malloc(count * sizeof(float));
    if (!buf) {
        fclose(f);
        return NULL;
    }
    size_t got = fread(buf, sizeof(float), count, f);
    fclose(f);
    if (got != count) {
        free(buf);
        return NULL;
    }
    *out_count = count;
    return buf;
}

static uint8_t *read_bin_file(const char *path, size_t *out_len) {
    FILE *f = fopen(path, "rb");
    if (!f) return NULL;
    fseek(f, 0, SEEK_END);
    long sz = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (sz <= 0) {
        fclose(f);
        return NULL;
    }
    uint8_t *buf = (uint8_t *)malloc((size_t)sz);
    if (!buf) {
        fclose(f);
        return NULL;
    }
    size_t got = fread(buf, 1, (size_t)sz, f);
    fclose(f);
    if (got != (size_t)sz) {
        free(buf);
        return NULL;
    }
    *out_len = (size_t)sz;
    return buf;
}

static void print_json_err(const char *msg) {
    printf("{\"ok\":false,\"error\":\"");
    for (const char *p = msg; p && *p; ++p) {
        if (*p == '"' || *p == '\\') { putchar('\\'); putchar(*p); }
        else if (*p == '\n') { fputs("\\n", stdout); }
        else if (*p == '\r') { fputs("\\r", stdout); }
        else if ((unsigned char)*p >= 0x20) { putchar(*p); }
    }
    printf("\"}\n");
}

static const char *arg_val(int argc, char **argv, const char *flag) {
    for (int i = 2; i < argc - 1; ++i) {
        if (strcmp(argv[i], flag) == 0) return argv[i + 1];
    }
    return NULL;
}

int main(int argc, char **argv) {
    if (argc < 2) {
        print_json_err("missing command");
        return 1;
    }
    const char *cmd = argv[1];

    if (strcmp(cmd, "version") == 0) {
        printf("{\"ok\":true,\"version\":%u}\n", tinyasr_version());
        return 0;
    }

    char err[512];
    err[0] = '\0';

    if (strcmp(cmd, "info") == 0) {
        const char *asr = arg_val(argc, argv, "--asr");
        const char *vad = arg_val(argc, argv, "--vad");
        if (!asr || !vad) {
            print_json_err("missing --asr or --vad");
            return 1;
        }
        tinyasr_models *m = tinyasr_load_file(asr, vad, err, sizeof(err));
        if (!m) {
            print_json_err(err[0] ? err : "failed to load model");
            return 1;
        }
        uint32_t n = tinyasr_lang_count(m);
        printf("{\"ok\":true,\"version\":%u,\"chunkMs\":%u,\"languages\":[", tinyasr_version(), tinyasr_chunk_ms(m));
        for (uint32_t i = 0; i < n; ++i) {
            const char *l = tinyasr_lang(m, i);
            if (i > 0) putchar(',');
            printf("\"%s\"", l ? l : "");
        }
        printf("]}\n");
        tinyasr_free(m);
        return 0;
    }

    if (strcmp(cmd, "detect") == 0) {
        const char *lid_path = arg_val(argc, argv, "--lid");
        const char *vad_path = arg_val(argc, argv, "--vad");
        const char *pcm_path = arg_val(argc, argv, "--pcm");
        const char *langs = arg_val(argc, argv, "--langs");
        if (!lid_path || !pcm_path || !langs) {
            print_json_err("missing --lid, --pcm, or --langs");
            return 1;
        }
        size_t lid_len = 0, vad_len = 0, pcm_n = 0;
        uint8_t *lid_buf = read_bin_file(lid_path, &lid_len);
        if (!lid_buf) {
            print_json_err("failed to read lid model");
            return 1;
        }
        float *pcm = read_f32_file(pcm_path, &pcm_n);
        if (!pcm) {
            free(lid_buf);
            print_json_err("failed to read pcm");
            return 1;
        }
        TinylidModel *lid = tinylid_load(lid_buf, lid_len);
        free(lid_buf);
        if (!lid) {
            free(pcm);
            print_json_err("failed to load tinylid");
            return 1;
        }
        if (vad_path) {
            uint8_t *vad_buf = read_bin_file(vad_path, &vad_len);
            if (vad_buf) {
                tinylid_set_vad(lid, vad_buf, vad_len);
                free(vad_buf);
            }
        }
        char lang[32];
        lang[0] = '\0';
        float prob = 0.0f;
        int rc = tinylid_detect(lid, pcm, pcm_n, langs, lang, sizeof(lang), &prob);
        free(pcm);
        tinylid_free(lid);
        if (rc == 1) {
            printf("{\"ok\":true,\"detected\":true,\"lang\":\"%s\",\"prob\":%.4f}\n", lang, prob);
        } else {
            printf("{\"ok\":true,\"detected\":false,\"lang\":\"\",\"prob\":0}\n");
        }
        return 0;
    }

    if (strcmp(cmd, "transcribe") == 0) {
        const char *asr = arg_val(argc, argv, "--asr");
        const char *vad = arg_val(argc, argv, "--vad");
        const char *para = arg_val(argc, argv, "--para");
        const char *lang = arg_val(argc, argv, "--lang");
        const char *pcm_path = arg_val(argc, argv, "--pcm");
        const char *threads_s = arg_val(argc, argv, "--threads");
        const char *beam_s = arg_val(argc, argv, "--beam");
        if (!asr || !vad || !lang || !pcm_path) {
            print_json_err("missing --asr, --vad, --lang, or --pcm");
            return 1;
        }
        int threads = threads_s ? atoi(threads_s) : 2;
        if (threads < 1) threads = 1;
        if (threads > 16) threads = 16;
        int beam = beam_s ? atoi(beam_s) : 4;
        if (beam < 0) beam = 0;
        if (beam > 8) beam = 8;

        size_t pcm_n = 0;
        float *pcm = read_f32_file(pcm_path, &pcm_n);
        if (!pcm) {
            print_json_err("failed to read pcm");
            return 1;
        }

        tinyasr_models *m = tinyasr_load_file(asr, vad, err, sizeof(err));
        if (!m) {
            free(pcm);
            print_json_err(err[0] ? err : "failed to load model");
            return 1;
        }
        if (para && para[0]) {
            tinyasr_set_para_file(m, para, err, sizeof(err));
        }
        tinyasr_set_threads(m, (uint32_t)threads);

        tinyasr_file *f = tinyasr_file_new(m, lang, (uint32_t)beam, err, sizeof(err));
        if (!f) {
            free(pcm);
            tinyasr_free(m);
            print_json_err(err[0] ? err : "failed to create transcription job");
            return 1;
        }

        printf("{\"ok\":true,\"lang\":\"%s\",\"samples\":%zu,\"chunks\":[", lang, pcm_n);
        int first_chunk = 1;
        const size_t chunk = 16000;
        for (size_t off = 0; off < pcm_n; off += chunk) {
            size_t len = (pcm_n - off < chunk) ? (pcm_n - off) : chunk;
            tinyasr_file_push(f, pcm + off, len);
            const char *ev;
            while ((ev = tinyasr_file_next(f)) != NULL) {
                if (!first_chunk) putchar(',');
                first_chunk = 0;
                fputs(ev, stdout);
            }
        }
        tinyasr_file_finish(f);
        const char *ev;
        while ((ev = tinyasr_file_next(f)) != NULL) {
            if (!first_chunk) putchar(',');
            first_chunk = 0;
            fputs(ev, stdout);
        }
        printf("]}\n");

        tinyasr_file_free(f);
        free(pcm);
        tinyasr_free(m);
        return 0;
    }

    print_json_err("unknown command");
    return 1;
}
